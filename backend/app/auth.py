import ipaddress
import logging
import sqlite3
import math
import re
import secrets
from dataclasses import dataclass
from datetime import timedelta

from . import audit, security
from .db import transaction
from .errors import AppError
from .timeutil import from_db, to_db

log = logging.getLogger("japri.auth")

COOKIE_NAME = "japri_session"
_ATTEMPT_RETENTION = timedelta(hours=24)


@dataclass(frozen=True)
class AdminIdentity:
    id: int
    email: str
    display_name: str
    role: str = "admin"
    division_id: int = None
    must_change_password: bool = False
    npp: str = None
    is_superadmin: bool = False


@dataclass(frozen=True)
class AdminSession:
    admin: AdminIdentity
    csrf_token: str
    token_hash: str


@dataclass(frozen=True)
class DriverIdentity:
    id: int
    display_name: str
    must_change_password: bool
    role: str = "driver"


@dataclass(frozen=True)
class DriverSession:
    driver: DriverIdentity
    csrf_token: str
    token_hash: str


def normalize_email(email):
    return email.strip().lower()


def normalize_npp(npp):
    npp = npp.strip().upper()
    if not re.fullmatch(r"[A-Z0-9.-]{3,20}", npp):
        raise AppError(422, "npp_invalid", "NPP harus 3–20 karakter huruf, angka, titik, atau strip.")
    return npp


def npp_taken(conn, npp, admin_id=None, driver_id=None):
    """NPP unik lintas semua akun (PRD 19 U1). Dipanggil di transaksi yang sama dengan penulisannya."""
    return conn.execute(
        "SELECT 1 FROM admin WHERE npp = ? COLLATE NOCASE AND deleted_at IS NULL AND id IS NOT ? "
        "UNION ALL SELECT 1 FROM driver_login WHERE npp = ? AND driver_id IS NOT ?",
        (npp, admin_id, npp, driver_id)).fetchone() is not None


def employee_internal_email():
    return f"{secrets.token_hex(16)}@employee.invalid"


def create_admin(conn, email, display_name, password, now):
    email = normalize_email(email)
    if "@" not in email or not 3 <= len(email) <= 254:
        raise ValueError("Email tidak valid.")
    display_name = display_name.strip()
    if not 1 <= len(display_name) <= 100:
        raise ValueError("Nama tampilan harus 1 sampai 100 karakter.")
    security.validate_new_password(password)
    password_hash = security.hash_password(password)
    try:
        with transaction(conn):
            cur = conn.execute(
                "INSERT INTO admin (email, password_hash, display_name, created_at) VALUES (?, ?, ?, ?)",
                (email, password_hash, display_name, to_db(now)),
            )
    except sqlite3.IntegrityError:
        raise ValueError("Email admin sudah dipakai.") from None
    return cur.lastrowid


def prepare_employee(npp, display_name, password):
    npp = normalize_npp(npp)
    display_name = display_name.strip()
    if not 1 <= len(display_name) <= 100:
        raise AppError(422, "name_invalid", "Nama harus 1 sampai 100 karakter.")
    try:
        security.validate_new_password(password)
    except ValueError as exc:
        raise AppError(422, "password_invalid", str(exc)) from None
    password_hash = security.hash_password(password)
    return npp, display_name, password_hash


def create_employee(conn, npp, display_name, password, division_id, now, actor):
    from . import divisions

    npp, display_name, password_hash = prepare_employee(npp, display_name, password)
    with transaction(conn):
        divisions.require_active(conn, division_id)
        if npp_taken(conn, npp):
            raise AppError(409, "npp_exists", "NPP sudah terdaftar.")
        cur = conn.execute(
            "INSERT INTO admin (email, npp, password_hash, display_name, role, division_id, must_change_password, created_at) "
            "VALUES (?, ?, ?, ?, 'employee', ?, 1, ?)",
            (employee_internal_email(), npp, password_hash, display_name, division_id, to_db(now)),
        )
        audit.write(conn, actor=actor, entity_type="account", entity_id=cur.lastrowid, action="create", now=now,
                    after={"npp": npp, "display_name": display_name, "division_id": division_id, "is_active": True})
    return {"id": cur.lastrowid, "npp": npp, "display_name": display_name, "division_id": division_id,
            "must_change_password": True}


def change_employee_password(conn, employee_id, current_password, new_password, actor, now):
    try:
        security.validate_new_password(new_password)
    except ValueError as exc:
        raise AppError(422, "password_invalid", str(exc)) from None
    with transaction(conn):
        row = conn.execute("SELECT password_hash FROM admin WHERE id = ? AND role = 'employee' AND is_active = 1",
                           (employee_id,)).fetchone()
        if row is None or not security.verify_password(row["password_hash"], current_password):
            raise AppError(401, "invalid_credentials", "Kata sandi saat ini salah.")
        if security.verify_password(row["password_hash"], new_password):
            raise AppError(422, "password_unchanged", "Kata sandi baru harus berbeda.")
        conn.execute("UPDATE admin SET password_hash = ?, must_change_password = 0 WHERE id = ?",
                     (security.hash_password(new_password), employee_id))
        conn.execute("DELETE FROM session WHERE admin_id = ?", (employee_id,))
        audit.write(conn, actor=actor, entity_type="account", entity_id=employee_id,
                    action="change_password", now=now, fields=[])


def update_employee(conn, employee_id, changes, actor, now):
    from . import divisions

    with transaction(conn):
        row = conn.execute("SELECT npp, display_name, division_id, is_active FROM admin "
                           "WHERE id = ? AND role = 'employee' AND deleted_at IS NULL", (employee_id,)).fetchone()
        if row is None:
            raise AppError(404, "not_found", "Pegawai tidak ditemukan.")
        npp = normalize_npp(changes.get("npp", row["npp"]))
        name = changes.get("display_name", row["display_name"]).strip()
        if not 1 <= len(name) <= 100:
            raise AppError(422, "name_invalid", "Nama harus 1 sampai 100 karakter.")
        division_id = changes.get("division_id", row["division_id"])
        if division_id != row["division_id"]:
            divisions.require_active(conn, division_id)
        if npp_taken(conn, npp, admin_id=employee_id):
            raise AppError(409, "npp_exists", "NPP sudah terdaftar.")
        active = changes.get("is_active", bool(row["is_active"]))
        before = {"npp": row["npp"], "display_name": row["display_name"],
                  "division_id": row["division_id"], "is_active": bool(row["is_active"])}
        after = {"npp": npp, "display_name": name, "division_id": division_id, "is_active": bool(active)}
        conn.execute("UPDATE admin SET npp = ?, display_name = ?, division_id = ?, is_active = ? WHERE id = ?",
                     (npp, name, division_id, int(active), employee_id))
        if not active:
            conn.execute("DELETE FROM session WHERE admin_id = ?", (employee_id,))
        if before != after:
            audit.write(conn, actor=actor, entity_type="account", entity_id=employee_id,
                        action="update", now=now, before=before, after=after)
    return {"id": employee_id, "npp": npp, "display_name": name, "division_id": division_id,
            "is_active": bool(active)}


def reset_employee_password(conn, employee_id, password, actor, now):
    try:
        security.validate_new_password(password)
    except ValueError as exc:
        raise AppError(422, "password_invalid", str(exc)) from None
    digest = security.hash_password(password)
    with transaction(conn):
        cur = conn.execute("UPDATE admin SET password_hash = ?, must_change_password = 1 "
                           "WHERE id = ? AND role = 'employee' AND deleted_at IS NULL", (digest, employee_id))
        if not cur.rowcount:
            raise AppError(404, "not_found", "Pegawai tidak ditemukan.")
        conn.execute("DELETE FROM session WHERE admin_id = ?", (employee_id,))
        audit.write(conn, actor=actor, entity_type="account", entity_id=employee_id,
                    action="reset_password", now=now, fields=[])


def delete_employee(conn, employee_id, now, actor):
    with transaction(conn):
        row = conn.execute("SELECT npp, display_name, division_id, is_active FROM admin "
                           "WHERE id = ? AND role = 'employee' AND deleted_at IS NULL", (employee_id,)).fetchone()
        if row is None:
            raise AppError(404, "not_found", "Pegawai tidak ditemukan.")
        before = {"npp": row["npp"], "display_name": row["display_name"],
                  "division_id": row["division_id"], "is_active": bool(row["is_active"]), "deleted_at": None}
        conn.execute("UPDATE admin SET is_active = 0, deleted_at = ? "
                     "WHERE id = ? AND role = 'employee' AND deleted_at IS NULL", (to_db(now), employee_id))
        conn.execute("DELETE FROM session WHERE admin_id = ?", (employee_id,))
        audit.write(conn, actor=actor, entity_type="account", entity_id=employee_id, action="delete", now=now,
                    before=before, after={**before, "is_active": False, "deleted_at": to_db(now)})


def _contact_username(value):
    """Terima username, @username, atau https://t.me/username (PRD 19.1 U19). Kosong berarti dihapus."""
    value = value.strip()
    if not value:
        return None
    match = re.fullmatch(r"(?:https://t\.me/|@)?([A-Za-z][A-Za-z0-9_]{4,31})/?", value)
    if not match:
        raise AppError(422, "telegram_link_invalid", "Isi username Telegram atau tautan https://t.me/username.",
                       [{"field": "telegram_link", "reason": "telegram_link_invalid"}])
    return match[1]


def admin_profile(conn, admin_id):
    row = conn.execute("SELECT id, email, display_name, is_superadmin, contact_telegram, is_grab_contact FROM admin "
                       "WHERE id = ?", (admin_id,)).fetchone()
    return {"id": row["id"], "email": row["email"], "display_name": row["display_name"],
            "is_superadmin": bool(row["is_superadmin"]), "telegram_link": row["contact_telegram"],
            "is_grab_contact": bool(row["is_grab_contact"])}


def grab_contact(conn):
    """Admin yang ditandai sebagai kontak dan masih aktif, atau None."""
    return conn.execute(
        "SELECT display_name, contact_telegram FROM admin WHERE is_grab_contact = 1 AND role = 'admin' AND is_active = 1 "
        "AND deleted_at IS NULL AND contact_telegram IS NOT NULL").fetchone()


def update_admin_profile(conn, admin_id, changes, actor, now):
    with transaction(conn):
        row = conn.execute("SELECT email, display_name, contact_telegram, is_grab_contact FROM admin "
                           "WHERE id = ? AND role = 'admin'", (admin_id,)).fetchone()
        email = normalize_email(changes.get("email", row["email"]))
        name = changes.get("display_name", row["display_name"]).strip()
        if "@" not in email or not 3 <= len(email) <= 254:
            raise AppError(422, "email_invalid", "Email tidak valid.")
        if not 1 <= len(name) <= 100:
            raise AppError(422, "name_invalid", "Nama harus 1 sampai 100 karakter.")
        if conn.execute("SELECT 1 FROM admin WHERE email = ? AND id != ?", (email, admin_id)).fetchone():
            raise AppError(409, "email_exists", "Email sudah terdaftar.")
        link = _contact_username(changes["telegram_link"]) if "telegram_link" in changes else row["contact_telegram"]
        contact = changes.get("is_grab_contact", bool(row["is_grab_contact"]) and link is not None)
        if contact and link is None:
            raise AppError(422, "grab_contact_needs_link", "Isi Link Telegram sebelum menjadi kontak Grab Bisnis.",
                           [{"field": "telegram_link", "reason": "grab_contact_needs_link"}])
        before = {"email": row["email"], "display_name": row["display_name"], "telegram_link": row["contact_telegram"],
                  "is_grab_contact": bool(row["is_grab_contact"])}
        after = {"email": email, "display_name": name, "telegram_link": link, "is_grab_contact": contact}
        if contact:  # hanya satu kontak: yang lama dimatikan di transaksi yang sama
            for other in conn.execute("SELECT id FROM admin WHERE is_grab_contact = 1 AND id != ?", (admin_id,)).fetchall():
                conn.execute("UPDATE admin SET is_grab_contact = 0 WHERE id = ?", (other["id"],))
                audit.write(conn, actor=actor, entity_type="account", entity_id=other["id"], action="update", now=now,
                            before={"is_grab_contact": True}, after={"is_grab_contact": False})
        conn.execute("UPDATE admin SET email = ?, display_name = ?, contact_telegram = ?, is_grab_contact = ? WHERE id = ?",
                     (email, name, link, int(contact), admin_id))
        if before != after:
            audit.write(conn, actor=actor, entity_type="account", entity_id=admin_id,
                        action="update", now=now, before=before, after=after)
        profile = admin_profile(conn, admin_id)
    return profile


def change_admin_password(conn, admin_id, current_password, new_password, actor, now):
    try:
        security.validate_new_password(new_password)
    except ValueError as exc:
        raise AppError(422, "password_invalid", str(exc)) from None
    with transaction(conn):
        row = conn.execute("SELECT password_hash FROM admin WHERE id = ? AND role = 'admin'", (admin_id,)).fetchone()
        if row is None or not security.verify_password(row["password_hash"], current_password):
            raise AppError(401, "invalid_credentials", "Kata sandi saat ini salah.")
        if security.verify_password(row["password_hash"], new_password):
            raise AppError(422, "password_unchanged", "Kata sandi baru harus berbeda.")
        conn.execute("UPDATE admin SET password_hash = ?, must_change_password = 0 WHERE id = ?",
                     (security.hash_password(new_password), admin_id))
        conn.execute("DELETE FROM session WHERE admin_id = ?", (admin_id,))
        audit.write(conn, actor=actor, entity_type="account", entity_id=admin_id,
                    action="change_password", now=now, fields=[])


def set_telegram_user(conn, email, telegram_user_id):
    """Daftarkan akun Telegram admin agar perintah booking di grup dikenali (6.6)."""
    with transaction(conn):
        if conn.execute("SELECT 1 FROM admin WHERE telegram_user_id = ? AND email != ?", (telegram_user_id, normalize_email(email))).fetchone():
            raise ValueError("Akun Telegram itu sudah terdaftar untuk admin lain.")
        cur = conn.execute("UPDATE admin SET telegram_user_id = ? WHERE email = ? AND role = 'admin'", (telegram_user_id, normalize_email(email)))
        if cur.rowcount == 0:
            raise ValueError("Akun admin tidak ditemukan.")


def reset_password(conn, email, password):
    security.validate_new_password(password)
    password_hash = security.hash_password(password)
    with transaction(conn):
        row = conn.execute("SELECT id FROM admin WHERE email = ? AND role = 'admin'", (normalize_email(email),)).fetchone()
        if row is None:
            raise ValueError("Akun admin tidak ditemukan.")
        conn.execute("UPDATE admin SET password_hash = ? WHERE id = ?", (password_hash, row["id"]))
        conn.execute("DELETE FROM session WHERE admin_id = ?", (row["id"],))


def _admin_item(row, self_id):
    return {"id": row["id"], "email": row["email"], "display_name": row["display_name"],
            "is_superadmin": bool(row["is_superadmin"]), "is_active": bool(row["is_active"]), "is_self": row["id"] == self_id}


def list_admins(conn, self_id):
    rows = conn.execute("SELECT id, email, display_name, is_superadmin, is_active FROM admin WHERE role = 'admin' "
                        "ORDER BY display_name, id").fetchall()
    return {"items": [_admin_item(r, self_id) for r in rows]}


def add_admin(conn, actor, now, email, display_name, is_superadmin, self_id):
    """Admin baru dengan kata sandi sementara acak, hanya dikembalikan sekali (PRD 17 S8). Tidak dicatat di log."""
    email = normalize_email(email)
    if "@" not in email or not 3 <= len(email) <= 254:
        raise AppError(422, "validation_error", "Email tidak valid.", [{"field": "email", "reason": "validation_error"}])
    display_name = display_name.strip()
    if not 1 <= len(display_name) <= 100:
        raise AppError(422, "validation_error", "Nama harus 1 sampai 100 karakter.",
                       [{"field": "display_name", "reason": "validation_error"}])
    temporary = secrets.token_urlsafe(12)
    password_hash = security.hash_password(temporary)
    with transaction(conn):
        try:
            cur = conn.execute(
                "INSERT INTO admin (email, password_hash, display_name, role, is_superadmin, must_change_password, created_at) "
                "VALUES (?, ?, ?, 'admin', ?, 1, ?)", (email, password_hash, display_name, int(is_superadmin), to_db(now)))
        except sqlite3.IntegrityError:
            raise AppError(409, "email_exists", "Email sudah dipakai.", [{"field": "email", "reason": "email_exists"}]) from None
        item = {"id": cur.lastrowid, "email": email, "display_name": display_name, "is_superadmin": bool(is_superadmin),
                "is_active": True}
        audit.write(conn, actor=actor, entity_type="account", entity_id=item["id"], action="create", now=now, after=item)
    return _admin_item(item, self_id), temporary


def update_admin(conn, actor, now, admin_id, self_id, changes):
    with transaction(conn):
        row = conn.execute("SELECT id, email, display_name, is_superadmin, is_active FROM admin WHERE id = ? AND role = 'admin'",
                           (admin_id,)).fetchone()
        if row is None:
            raise AppError(404, "not_found", "Admin tidak ditemukan.")
        before = {"email": row["email"], "display_name": row["display_name"], "is_superadmin": bool(row["is_superadmin"]),
                  "is_active": bool(row["is_active"])}
        after = dict(before)
        if "email" in changes:
            after["email"] = normalize_email(changes["email"])
        if "display_name" in changes:
            after["display_name"] = changes["display_name"].strip()
        for key in ("is_superadmin", "is_active"):
            if key in changes:
                after[key] = bool(changes[key])
        if admin_id == self_id and (not after["is_active"] or not after["is_superadmin"]):
            code = "self_deactivate" if not after["is_active"] else "self_demote"
            raise AppError(422, code, "Anda tidak bisa menonaktifkan atau mencabut superadmin sendiri.")
        try:
            conn.execute("UPDATE admin SET email = ?, display_name = ?, is_superadmin = ?, is_active = ? WHERE id = ?",
                         (after["email"], after["display_name"], int(after["is_superadmin"]), int(after["is_active"]), admin_id))
        except sqlite3.IntegrityError:
            raise AppError(409, "email_exists", "Email sudah dipakai.", [{"field": "email", "reason": "email_exists"}]) from None
        if not after["is_active"]:
            conn.execute("DELETE FROM session WHERE admin_id = ?", (admin_id,))
        if after != before:
            audit.write(conn, actor=actor, entity_type="account", entity_id=admin_id, action="update", now=now,
                        before=before, after=after)
    return _admin_item({"id": admin_id, **{k: after[k] for k in after}}, self_id)


def reset_admin_password(conn, actor, now, admin_id, password):
    try:
        security.validate_new_password(password)
    except ValueError as exc:
        raise AppError(422, "password_invalid", str(exc), [{"field": "temporary_password", "reason": "password_invalid"}]) from None
    password_hash = security.hash_password(password)
    with transaction(conn):
        row = conn.execute("SELECT email FROM admin WHERE id = ? AND role = 'admin'", (admin_id,)).fetchone()
        if row is None:
            raise AppError(404, "not_found", "Admin tidak ditemukan.")
        conn.execute("UPDATE admin SET password_hash = ?, must_change_password = 1 WHERE id = ?", (password_hash, admin_id))
        conn.execute("DELETE FROM session WHERE admin_id = ?", (admin_id,))
        audit.write(conn, actor=actor, entity_type="account", entity_id=admin_id, action="reset_password", now=now,
                    fields=["password_hash", "must_change_password"])


def set_superadmin(conn, email, value=True):
    """Penetapan superadmin lewat CLI (PRD 17 S8): tidak ada sandi yang diminta atau ditulis di sini."""
    with transaction(conn):
        cur = conn.execute("UPDATE admin SET is_superadmin = ? WHERE email = ? AND role = 'admin'",
                           (int(value), normalize_email(email)))
        if cur.rowcount == 0:
            raise ValueError("Akun admin tidak ditemukan.")


def lock_key(ip):
    """Kunci lockout: IPv6 dipetakan ke prefiks /64 (satu pelanggan memegang seluruh /64, jadi alamat acak tidak
    menghindari kunci); IPv4-mapped diperlakukan sebagai IPv4. Nilai tak dikenal dipakai apa adanya."""
    try:
        addr = ipaddress.ip_address(ip)
    except ValueError:
        return ip
    if addr.version == 6 and addr.ipv4_mapped:
        return str(addr.ipv4_mapped)
    if addr.version == 6:
        return str(ipaddress.ip_network(f"{addr}/64", strict=False))
    return str(addr)


def _blocked_seconds(conn, identifier, ip, now, settings):
    """Terkunci bila (identifier, IP) gagal login_max_failures kali, atau IP itu gagal login_ip_max_failures kali lintas
    identifier. Tidak ada kunci per identifier lintas IP: pihak luar tidak boleh bisa mengunci akun orang (SEC-1)."""
    since = to_db(now - timedelta(minutes=settings.login_window_minutes))
    blocked = 0
    for where, params, limit in (
        ("email_norm = ? AND ip = ?", (identifier, ip), settings.login_max_failures),
        ("ip = ?", (ip,), settings.login_ip_max_failures),
    ):
        rows = conn.execute(
            f"SELECT attempted_at FROM login_attempt WHERE {where} AND success = 0 AND attempted_at > ? "
            "ORDER BY attempted_at DESC LIMIT ?", (*params, since, limit)).fetchall()
        if len(rows) >= limit:
            unblock_at = from_db(rows[-1]["attempted_at"]) + timedelta(minutes=settings.login_window_minutes)
            blocked = max(blocked, 1, math.ceil((unblock_at - now).total_seconds()))
    return blocked


def purge_expired(conn, now, settings):
    conn.execute("DELETE FROM session WHERE expires_at <= ?", (to_db(now),))
    conn.execute(
        "DELETE FROM session WHERE last_seen_at <= ? AND (julianday(expires_at) - julianday(created_at)) * 1440 <= ?",
        (to_db(now - timedelta(minutes=settings.session_idle_minutes)), settings.session_ttl_minutes + 0.5),
    )
    conn.execute("DELETE FROM driver_session WHERE expires_at <= ? OR last_seen_at <= ?",
                 (to_db(now), to_db(now - timedelta(minutes=settings.session_idle_minutes))))
    conn.execute("DELETE FROM login_attempt WHERE attempted_at <= ?", (to_db(now - _ATTEMPT_RETENTION),))


def _is_long(created_at, expires_at, settings):
    """Sesi tautan Telegram dikenali dari masa hidupnya yang melebihi sesi biasa (tanpa kolom baru).
    shortcut: bila JAPRI_SESSION_TTL_MINUTES diset >= JAPRI_TELEGRAM_SESSION_DAYS, penanda ini tak lagi membedakan; upgrade ke kolom session.long_lived."""
    return from_db(expires_at) - from_db(created_at) > timedelta(minutes=settings.session_ttl_minutes)


def open_session(conn, settings, admin_id, ip, user_agent, now, ttl=None):
    """Sesi baru; pemanggil yang menjaga transaksinya. Mengembalikan (token cookie, token CSRF)."""
    ttl = ttl or timedelta(minutes=settings.session_ttl_minutes)
    token, csrf = security.new_token(), security.new_token()
    conn.execute(
        "INSERT INTO session (token_hash, admin_id, csrf_token, created_at, expires_at, last_seen_at, ip, user_agent) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (security.hash_token(token), admin_id, csrf, to_db(now), to_db(now + ttl),
         to_db(now), ip, (user_agent or "")[:255]),
    )
    return token, csrf


def login(conn, settings, identifier, password, ip, user_agent, now, role=None):
    identifier = identifier.strip().lower()
    purge_expired(conn, now, settings)
    lock_ip = lock_key(ip)
    retry_after = _blocked_seconds(conn, identifier, lock_ip, now, settings)
    if retry_after:
        log.info("login diblokir sementara ip=%s", ip)
        raise AppError(
            429,
            "too_many_attempts",
            "Terlalu banyak percobaan login. Login diblokir sementara, coba lagi nanti.",
            headers={"Retry-After": str(retry_after)},
        )

    lookup = "email" if "@" in identifier else "npp"
    admin = conn.execute(
        f"SELECT id, email, npp, display_name, password_hash, is_active, role, division_id, must_change_password, is_superadmin "
        f"FROM admin WHERE {lookup} = ? COLLATE NOCASE AND deleted_at IS NULL", (identifier,)
    ).fetchone()
    driver = None
    if admin is None and role is None and "@" not in identifier:  # driver hanya lewat login gabungan
        driver = conn.execute(
            "SELECT l.driver_id, l.password_hash, l.must_change_password, d.name FROM driver_login l "
            "JOIN driver d ON d.id = l.driver_id WHERE l.npp = ? AND d.is_active = 1", (identifier,)).fetchone()
    if driver is not None:
        ok = security.verify_password(driver["password_hash"], password)
    elif admin is None:
        security.verify_dummy(password)
        ok = False
    else:
        ok = (security.verify_password(admin["password_hash"], password) and bool(admin["is_active"])
              and (role is None or admin["role"] == role)
              and (("@" in identifier and (role == "employee" or admin["role"] == "admin")
                    and not admin["email"].endswith("@employee.invalid"))
                   or ("@" not in identifier and admin["role"] == "employee")))

    if not ok:
        conn.execute(
            "INSERT INTO login_attempt (email_norm, ip, attempted_at, success) VALUES (?, ?, ?, 0)",
            (identifier, lock_ip, to_db(now)),
        )
        log.info("login gagal ip=%s", ip)
        raise AppError(401, "invalid_credentials", "NPP atau email atau kata sandi salah.")

    with transaction(conn):
        conn.execute(
            "INSERT INTO login_attempt (email_norm, ip, attempted_at, success) VALUES (?, ?, ?, 1)",
            (identifier, lock_ip, to_db(now)),
        )
        if driver is not None:
            token, csrf = _open_driver_session(conn, settings, driver["driver_id"], now)
        else:
            token, csrf = open_session(conn, settings, admin["id"], ip, user_agent, now)
    if driver is not None:
        log.info("login berhasil driver_id=%s ip=%s", driver["driver_id"], ip)
        return DriverIdentity(driver["driver_id"], driver["name"], bool(driver["must_change_password"])), token, csrf
    log.info("login berhasil admin_id=%s ip=%s", admin["id"], ip)
    return AdminIdentity(admin["id"], admin["email"], admin["display_name"], admin["role"],
                         admin["division_id"], bool(admin["must_change_password"]), admin["npp"],
                         bool(admin["is_superadmin"])), token, csrf


def load_session(conn, token, now, settings):
    """Kembalikan AdminSession atau lempar AppError 401. Sesi kedaluwarsa dihapus."""
    row = conn.execute(
        "SELECT s.token_hash, s.csrf_token, s.created_at, s.expires_at, s.last_seen_at, a.id AS admin_id, a.email, "
        "a.display_name, a.is_active, a.role, a.division_id, a.must_change_password, a.npp, a.is_superadmin "
        "FROM session s JOIN admin a ON a.id = s.admin_id WHERE s.token_hash = ?",
        (security.hash_token(token),),
    ).fetchone()
    if row is None or not row["is_active"]:
        raise AppError(401, "unauthenticated", "Silakan login terlebih dahulu.")
    idle_limit = from_db(row["last_seen_at"]) + timedelta(minutes=settings.session_idle_minutes)
    idle = now >= idle_limit and not _is_long(row["created_at"], row["expires_at"], settings)
    if now >= from_db(row["expires_at"]) or idle:
        conn.execute("DELETE FROM session WHERE token_hash = ?", (row["token_hash"],))
        raise AppError(401, "session_expired", "Sesi Anda sudah berakhir. Silakan login lagi.")
    identity = AdminIdentity(row["admin_id"], row["email"], row["display_name"], row["role"],
                             row["division_id"], bool(row["must_change_password"]), row["npp"],
                             bool(row["is_superadmin"]))
    return AdminSession(identity, row["csrf_token"], row["token_hash"])


def touch_session(conn, token_hash, now):
    conn.execute("UPDATE session SET last_seen_at = ? WHERE token_hash = ?", (to_db(now), token_hash))


def end_session(conn, token_hash):
    conn.execute("DELETE FROM session WHERE token_hash = ?", (token_hash,))


def prepare_driver_login(npp, password):
    """Validasi dan hash di luar transaksi. Nilai None berarti tidak diubah."""
    if npp is not None:
        npp = normalize_npp(npp)
    if password is None:
        return npp, None
    try:
        security.validate_new_password(password)
    except ValueError as exc:
        raise AppError(422, "password_invalid", str(exc),
                       [{"field": "temporary_password", "reason": "password_invalid"}]) from None
    return npp, security.hash_password(password)


def set_driver_login(conn, actor, now, driver_id, npp, password_hash):
    """Buat atau ganti akun driver; pemanggil membuka transaksi. NPP tidak pernah dikembalikan atau diaudit."""
    if npp is None and password_hash is None:
        return
    row = conn.execute("SELECT npp, password_hash, must_change_password FROM driver_login WHERE driver_id = ?",
                       (driver_id,)).fetchone()
    if row is None and (npp is None or password_hash is None):
        field = "npp" if npp is None else "temporary_password"
        raise AppError(422, "driver_login_incomplete", "Akun baru butuh NPP dan kata sandi sementara.",
                       [{"field": field, "reason": "driver_login_incomplete"}])
    if npp is not None and npp_taken(conn, npp, driver_id=driver_id):
        raise AppError(409, "npp_exists", "NPP sudah terdaftar.", [{"field": "npp", "reason": "npp_exists"}])
    conn.execute(
        "INSERT INTO driver_login (driver_id, npp, password_hash, must_change_password, updated_at) VALUES (?, ?, ?, ?, ?) "
        "ON CONFLICT (driver_id) DO UPDATE SET npp = excluded.npp, password_hash = excluded.password_hash, "
        "must_change_password = excluded.must_change_password, updated_at = excluded.updated_at",
        (driver_id, npp or row["npp"], password_hash or row["password_hash"],
         1 if password_hash else row["must_change_password"], to_db(now)))
    conn.execute("DELETE FROM driver_session WHERE driver_id = ?", (driver_id,))
    audit.write(conn, actor=actor, entity_type="driver", entity_id=driver_id, action="update", now=now, fields=["login"])


def _open_driver_session(conn, settings, driver_id, now):
    token, csrf = security.new_token(), security.new_token()
    conn.execute(
        "INSERT INTO driver_session (token_hash, driver_id, csrf_token, created_at, expires_at, last_seen_at) "
        "VALUES (?, ?, ?, ?, ?, ?)",
        (security.hash_token(token), driver_id, csrf, to_db(now),
         to_db(now + timedelta(minutes=settings.session_ttl_minutes)), to_db(now)))
    return token, csrf


def load_driver_session(conn, token, now, settings):
    row = conn.execute(
        "SELECT s.token_hash, s.csrf_token, s.expires_at, s.last_seen_at, l.driver_id, l.must_change_password, d.name "
        "FROM driver_session s JOIN driver_login l ON l.driver_id = s.driver_id JOIN driver d ON d.id = l.driver_id "
        "WHERE s.token_hash = ? AND d.is_active = 1", (security.hash_token(token),)).fetchone()
    if row is None:
        raise AppError(401, "unauthenticated", "Silakan login terlebih dahulu.")
    if now >= from_db(row["expires_at"]) or \
            now >= from_db(row["last_seen_at"]) + timedelta(minutes=settings.session_idle_minutes):
        end_driver_session(conn, row["token_hash"])
        raise AppError(401, "session_expired", "Sesi Anda sudah berakhir. Silakan login lagi.")
    identity = DriverIdentity(row["driver_id"], row["name"], bool(row["must_change_password"]))
    return DriverSession(identity, row["csrf_token"], row["token_hash"])


def touch_driver_session(conn, token_hash, now):
    conn.execute("UPDATE driver_session SET last_seen_at = ? WHERE token_hash = ?", (to_db(now), token_hash))


def end_driver_session(conn, token_hash):
    conn.execute("DELETE FROM driver_session WHERE token_hash = ?", (token_hash,))


def change_driver_password(conn, driver_id, current_password, new_password, actor, now):
    try:
        security.validate_new_password(new_password)
    except ValueError as exc:
        raise AppError(422, "password_invalid", str(exc)) from None
    with transaction(conn):
        row = conn.execute("SELECT password_hash FROM driver_login WHERE driver_id = ?", (driver_id,)).fetchone()
        if row is None or not security.verify_password(row["password_hash"], current_password):
            raise AppError(401, "invalid_credentials", "Kata sandi saat ini salah.")
        if security.verify_password(row["password_hash"], new_password):
            raise AppError(422, "password_unchanged", "Kata sandi baru harus berbeda.")
        conn.execute("UPDATE driver_login SET password_hash = ?, must_change_password = 0, updated_at = ? WHERE driver_id = ?",
                     (security.hash_password(new_password), to_db(now), driver_id))
        conn.execute("DELETE FROM driver_session WHERE driver_id = ?", (driver_id,))
        audit.write(conn, actor=actor, entity_type="driver", entity_id=driver_id, action="change_password", now=now, fields=[])
