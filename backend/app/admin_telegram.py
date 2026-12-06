"""Penautan akun admin ke bot dan tautan login sekali pakai untuk /booking (ARD 27 K1, K2). Hanya hash token yang disimpan."""

import secrets
from datetime import timedelta

from . import audit, auth
from .audit import Actor
from .db import transaction
from .errors import AppError
from .security import hash_token
from .timeutil import to_db, to_wib_iso

LOGIN_TTL = timedelta(minutes=5)
CODE_TTL = timedelta(hours=1)
LOGIN_RATE = (3, timedelta(minutes=10))  # (jumlah, jendela) tautan login per admin


def status(conn, settings, admin_id):
    row = conn.execute(
        "SELECT telegram_chat_id, telegram_linked_at, notify_employee_bookings FROM admin WHERE id = ?", (admin_id,)
    ).fetchone()
    return {
        "linked": row["telegram_chat_id"] is not None,
        "linked_at": to_wib_iso(row["telegram_linked_at"]) if row["telegram_linked_at"] else None,
        "notify_employee_bookings": bool(row["notify_employee_bookings"]),
        "bot_username": settings.telegram_bot_username or None,
    }


def create_code(conn, actor, now, settings):
    admin_id = actor.admin_id
    with transaction(conn):
        stamp = to_db(now)
        conn.execute("UPDATE admin_telegram_code SET expires_at = ? WHERE admin_id = ? AND used_at IS NULL AND expires_at > ?",
                     (stamp, admin_id, stamp))
        code = secrets.token_urlsafe(24)
        expires_at = now + CODE_TTL
        conn.execute("INSERT INTO admin_telegram_code (admin_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)",
                     (admin_id, hash_token(code), to_db(expires_at), stamp))
        audit.write(conn, actor=actor, entity_type="account", entity_id=admin_id, action="link", now=now,
                    after={"event": "telegram_code_created"})
    username = settings.telegram_bot_username
    return {"code": code, "deep_link": f"https://t.me/{username}?start={code}" if username else None,
            "expires_at": to_wib_iso(expires_at)}


def link_account(conn, now, code, chat_id, user_id):
    """('ok', nama) | ('invalid', None) | ('taken', None). Akun Telegram yang sama tidak boleh dipakai admin lain."""
    with transaction(conn):
        stamp = to_db(now)
        row = conn.execute(
            "SELECT c.id, c.admin_id, a.display_name FROM admin_telegram_code c JOIN admin a ON a.id = c.admin_id "
            "WHERE c.token_hash = ? AND c.used_at IS NULL AND c.expires_at > ? AND a.is_active = 1 AND a.role = 'admin'",
            (hash_token(code), stamp),
        ).fetchone()
        if row is None:
            return "invalid", None
        if conn.execute("SELECT 1 FROM admin WHERE id != ? AND (telegram_user_id = ? OR telegram_chat_id = ?) "
                        "UNION ALL SELECT 1 FROM driver_telegram_link WHERE telegram_user_id = ? OR telegram_chat_id = ?",
                        (row["admin_id"], user_id, chat_id, user_id, chat_id)).fetchone():
            return "taken", None
        if conn.execute("UPDATE admin_telegram_code SET used_at = ? WHERE id = ? AND used_at IS NULL",
                        (stamp, row["id"])).rowcount == 0:
            return "invalid", None
        conn.execute("UPDATE admin SET telegram_user_id = ?, telegram_chat_id = ?, telegram_linked_at = ? WHERE id = ?",
                     (user_id, chat_id, stamp, row["admin_id"]))
        audit.write(conn, actor=Actor.admin(row["admin_id"], row["display_name"]), entity_type="account",
                    entity_id=row["admin_id"], action="link", now=now, after={"telegram_linked": True})
        return "ok", row["display_name"]


def unlink(conn, actor, now):
    admin_id = actor.admin_id
    with transaction(conn):
        stamp = to_db(now)
        conn.execute("UPDATE admin_telegram_code SET expires_at = ? WHERE admin_id = ? AND used_at IS NULL AND expires_at > ?",
                     (stamp, admin_id, stamp))
        conn.execute("UPDATE admin_login_token SET expires_at = ? WHERE admin_id = ? AND used_at IS NULL AND expires_at > ?",
                     (stamp, admin_id, stamp))
        old = conn.execute("SELECT telegram_chat_id FROM admin WHERE id = ?", (admin_id,)).fetchone()
        conn.execute("UPDATE admin SET telegram_user_id = NULL, telegram_chat_id = NULL, telegram_linked_at = NULL WHERE id = ?",
                     (admin_id,))
        if old["telegram_chat_id"] is not None:
            audit.write(conn, actor=actor, entity_type="account", entity_id=admin_id, action="unlink", now=now,
                        before={"telegram_linked": True}, after={"telegram_linked": False})


def set_notify(conn, actor, now, value):
    with transaction(conn):
        old = conn.execute("SELECT notify_employee_bookings FROM admin WHERE id = ?", (actor.admin_id,)).fetchone()
        conn.execute("UPDATE admin SET notify_employee_bookings = ? WHERE id = ?", (int(value), actor.admin_id))
        if bool(old[0]) != value:
            audit.write(conn, actor=actor, entity_type="account", entity_id=actor.admin_id, action="update", now=now,
                        before={"notify_employee_bookings": bool(old[0])}, after={"notify_employee_bookings": value})


def linked_admin(conn, user_id, chat_id):
    """Admin aktif yang tertaut ke akun dan chat pribadi ini, atau None."""
    return conn.execute(
        "SELECT id, display_name FROM admin WHERE telegram_user_id = ? AND telegram_chat_id = ? AND is_active = 1 "
        "AND role = 'admin'", (user_id, chat_id)).fetchone()


def issue_login_token(conn, now, admin_id):
    """Token login sekali pakai (5 menit), atau None bila admin terlalu sering meminta. Token asli hanya ada di hasil ini."""
    with transaction(conn):
        count, window = LOGIN_RATE
        recent = conn.execute("SELECT COUNT(*) FROM admin_login_token WHERE admin_id = ? AND created_at > ?",
                              (admin_id, to_db(now - window))).fetchone()[0]
        if recent >= count:
            return None
        token = secrets.token_urlsafe(32)
        conn.execute("INSERT INTO admin_login_token (admin_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?)",
                     (admin_id, hash_token(token), to_db(now + LOGIN_TTL), to_db(now)))
        return token


def redeem_login_token(conn, settings, now, token, ip, user_agent):
    """(cookie, csrf) untuk sesi admin biasa. Token kedaluwarsa, terpakai, atau tak dikenal: AppError 401 tanpa rincian."""
    with transaction(conn):
        stamp = to_db(now)
        row = conn.execute(
            "SELECT t.id, t.admin_id FROM admin_login_token t JOIN admin a ON a.id = t.admin_id "
            "WHERE t.token_hash = ? AND t.used_at IS NULL AND t.expires_at > ? AND a.is_active = 1 AND a.role = 'admin' "
            "AND a.telegram_chat_id IS NOT NULL", (hash_token(token), stamp)).fetchone()
        if row is None or conn.execute("UPDATE admin_login_token SET used_at = ? WHERE id = ? AND used_at IS NULL",
                                       (stamp, row["id"])).rowcount == 0:
            raise AppError(401, "invalid_token", "Tautan tidak berlaku.")
        return auth.open_session(conn, settings, row["admin_id"], ip, user_agent, now)
