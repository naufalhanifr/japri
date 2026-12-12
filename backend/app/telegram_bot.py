"""Pesan masuk dari Telegram (SA 6.2, 6.4, 6.6). Identitas selalu dari `from.id`, bukan dari isi pesan atau nama."""

import re
from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta

from . import admin_telegram, bookings, messages, telegram_link
from .audit import Actor
from .errors import AppError
from .telegram import chat_commands
from .timeutil import WIB, to_db

_COMMAND = re.compile(r"^/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?(?:\s+(.*))?$", re.DOTALL)
_CODE = re.compile(r"^[A-Za-z0-9_-]{%d}$" % telegram_link.CODE_LENGTH)
_DONE_DATA = re.compile(r"^done:(\d{1,18})$")
_ADMIN_DATA = re.compile(r"^a:(oke|done|cancel):(\d{1,18})$")
_RESERVED = ("start", "selesai", "help", "oke", "cancel", "jadwal", "tolak")
_MAX_BUTTONS = 10
_STATE_LABELS = {"completed": "Selesai", "cancelled": "Dibatalkan"}
_MONTHS = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "mei": 5, "jun": 6, "jul": 7, "agu": 8, "ags": 8, "agt": 8,
           "sep": 9, "okt": 10, "nov": 11, "des": 12}
# Jam selesai boleh dihilangkan (`30 Okt 15:30`). Tanggal kedua tanpa jam selesai tidak cocok dan ditolak.
_WHEN = re.compile(
    r"^(?P<d1>.+?)\s+(?P<t1>\d{1,2}[:.]\d{2})"
    r"(?:\s*(?:-|–|—|s/d|sampai)\s*(?:(?P<d2>.+?)\s+)?(?P<t2>\d{1,2}[:.]\d{2}))?$",
    re.IGNORECASE,
)
_BOOKING_ERRORS = {
    "start_in_past": "Pesanan tidak bisa untuk waktu yang sudah lewat.",
    "invalid_range": "Jam selesai harus setelah jam mulai.",
}


@dataclass
class Context:
    conn: object
    settings: object
    now: object
    notifier: object
    out: list = field(default_factory=list)

    def send(self, chat_id, text, markup=None):
        self.out.append(("send", chat_id, text, markup))


class _Unreadable(Exception):
    pass


def handle_update(conn, settings, now, notifier, update):
    """Proses satu update. Hasilnya daftar balasan ("send", chat_id, teks, tombol) dan ("answer", id) untuk dikirim setelah commit."""
    ctx = Context(conn, settings, now, notifier)
    if isinstance(update.get("message"), dict):
        _message(ctx, update["message"])
    elif isinstance(update.get("callback_query"), dict):
        _callback(ctx, update["callback_query"])
    return ctx.out


def parse_command(text, bot_username):
    """(perintah huruf kecil, argumen). (None, None) bila bukan perintah atau ditujukan ke bot lain."""
    m = _COMMAND.match(text.strip())
    if not m:
        return None, None
    if m[2] and bot_username and m[2].lower() != bot_username.lower():
        return None, None
    return m[1].lower(), (m[3] or "").strip()


def _linked_driver(conn, user_id):
    return conn.execute(
        "SELECT d.id, d.name, l.telegram_chat_id, l.telegram_user_id FROM driver_telegram_link l "
        "JOIN driver d ON d.id = l.driver_id WHERE l.telegram_user_id = ?",
        (user_id,),
    ).fetchone()


def _obj(value):
    return value if isinstance(value, dict) else {}


def _message(ctx, msg):
    chat, sender = _obj(msg.get("chat")), _obj(msg.get("from"))
    if not isinstance(chat.get("id"), int) or not isinstance(sender.get("id"), int):
        return
    if not isinstance(msg.get("text"), str):
        return
    if chat.get("type") == "private":
        _private(ctx, msg, chat["id"], sender)
    elif chat.get("type") in ("group", "supergroup") and chat["id"] == ctx.settings.telegram_group_chat_id:
        _group(ctx, msg, chat["id"], sender["id"])


def _private(ctx, msg, chat_id, sender):
    text = msg["text"].strip()
    cmd, arg = parse_command(text, ctx.settings.telegram_bot_username)
    if text.startswith("/") and cmd is None:
        return
    if cmd in ("pesan", "booking"):
        return _booking_link(ctx, chat_id, sender)
    driver = _linked_driver(ctx.conn, sender["id"])
    if cmd == "start":
        if arg:
            return _link(ctx, chat_id, sender, arg)
        ctx.send(chat_id, messages.LINK_ALREADY.format(name=_esc(driver["name"])) if driver else messages.LINK_NOT_LINKED)
    elif cmd is None and _CODE.match(text):
        _link(ctx, chat_id, sender, text)  # kode driver atau admin; akun dua peran tetap bisa menautkan yang lain
    elif (action := _action(cmd, text)) and (admin := admin_telegram.linked_admin(ctx.conn, sender["id"], chat_id)) \
            and not (driver and _driver_has(ctx, msg, chat_id, driver, action)):
        _admin_command(ctx, msg, chat_id, admin, action, arg)
    elif driver is None:
        pass
    elif cmd == "selesai" or text.lower() == "selesai":
        _selesai(ctx, driver, chat_id)
    elif cmd == "oke":
        _oke(ctx, msg, chat_id, driver)
    elif cmd == "cancel":
        _cancel(ctx, msg, chat_id, driver, arg)
    elif cmd == "tolak":
        _tolak(ctx, msg, chat_id, driver, arg)
    elif cmd == "jadwal":
        _jadwal(ctx, chat_id, driver)
    else:
        ctx.send(chat_id, messages.HELP)


def _action(cmd, text):
    if cmd == "selesai" or text.lower() == "selesai":
        return "done"
    return cmd if cmd in ("oke", "cancel") else None


# Kandidat per perintah. `b.start_at <= :now` hanya dipakai "done".
_CANDIDATES = {"oke": "b.status = 'pending'", "done": "b.status = 'active' AND b.start_at <= :now",
               "cancel": "(b.status = 'pending' OR (b.status = 'active' AND b.start_at > :now))"}


def _driver_has(ctx, msg, chat_id, driver, action):
    """Akun driver sekaligus admin: perintah tetap dianggap aksi driver selama menyangkut pesanan miliknya."""
    if _replied_booking(ctx, msg, chat_id, driver) is not None:
        return True
    return ctx.conn.execute(
        f"SELECT 1 FROM booking b WHERE b.driver_id = :driver AND {_CANDIDATES[action]} LIMIT 1",
        {"driver": driver["id"], "now": to_db(ctx.now)}).fetchone() is not None


def _admin_command(ctx, msg, chat_id, admin, action, arg):
    """/oke, /selesai, /cancel dari chat pribadi admin (PRD 16 R1). Alasan /cancel opsional."""
    reason = " ".join((arg or "").split()) if action == "cancel" else ""
    if len(reason) > messages.CANCEL_REASON_MAX:
        return ctx.send(chat_id, messages.CANCEL_TOO_LONG)
    replied = _obj(msg.get("reply_to_message")).get("message_id")
    hit = replied is not None and ctx.conn.execute(
        "SELECT booking_id FROM telegram_message WHERE admin_id = ? AND chat_id = ? AND telegram_message_id = ?",
        (admin["id"], chat_id, replied)).fetchone()
    if hit:
        return _admin_act(ctx, chat_id, admin, action, hit["booking_id"], reason)
    # Admin boleh membatalkan yang sedang berjalan, sama dengan web.
    where = "b.status IN ('pending', 'active')" if action == "cancel" else _CANDIDATES[action]
    if action == "oke":
        ids = [r["id"] for r in bookings.open_pending(ctx.conn, ctx.now)]
    else:
        ids = [r["id"] for r in ctx.conn.execute(
            f"SELECT b.id FROM booking b WHERE {where} ORDER BY b.start_at, b.id", {"now": to_db(ctx.now)} if ":now" in where else {})]
    if not ids:
        return ctx.send(chat_id, messages.ADMIN_NONE[action])
    if len(ids) == 1:
        return _admin_act(ctx, chat_id, admin, action, ids[0], reason)
    buttons = [[{"text": messages.admin_button_label(bookings._get(ctx.conn, i)), "callback_data": f"a:{action}:{i}"}]
               for i in ids[:_MAX_BUTTONS]]
    buttons.append([{"text": "Batal", "callback_data": "cancel"}])
    text = messages.ADMIN_PICK[action]
    if len(ids) > _MAX_BUTTONS:
        text += "\n" + messages.ADMIN_PICK_MORE.format(n=len(ids) - _MAX_BUTTONS)
    if reason:  # callback_data maksimal 64 byte, jadi alasan dibawa di teks pesan pemilih
        text += "\n" + messages.REASON_PREFIX + _esc(reason)
    ctx.send(chat_id, text, {"inline_keyboard": buttons})


def _admin_act(ctx, chat_id, admin, action, booking_id, reason):
    actor = Actor.admin(admin["id"], admin["email"])
    try:
        if action == "oke":
            bookings.confirm(ctx.conn, actor, ctx.now, ctx.notifier, booking_id)
        elif action == "done":
            bookings.complete(ctx.conn, actor, ctx.now, ctx.notifier, booking_id)
        else:
            bookings.cancel(ctx.conn, actor, ctx.now, ctx.notifier, booking_id, reason or None, tell_group=True)
    except AppError as exc:
        return ctx.send(chat_id, _esc(exc.message))
    row = bookings._get(ctx.conn, booking_id)
    ctx.send(chat_id, messages.ADMIN_OK[action].format(name=_esc(row["driver_name"]), what=messages.summary(row)))


def _link(ctx, chat_id, sender, code):
    name = " ".join(p for p in (sender.get("first_name"), sender.get("last_name")) if p) or "Telegram"
    result, driver_name = telegram_link.link_account(
        ctx.conn, ctx.now, code, chat_id, sender["id"], sender.get("username"), name
    )
    if result == "invalid":
        result, admin_name = admin_telegram.link_account(ctx.conn, ctx.now, code, chat_id, sender["id"])
        if result == "ok":
            ctx.out.append(("commands", chat_id, chat_commands(ctx.conn, chat_id)))
            return ctx.send(chat_id, messages.LINK_OK_ADMIN.format(name=_esc(admin_name)))
    if result == "ok":
        ctx.out.append(("commands", chat_id, chat_commands(ctx.conn, chat_id)))
        ctx.send(chat_id, messages.LINK_OK.format(name=_esc(driver_name)))
    else:
        ctx.send(chat_id, messages.LINK_TAKEN if result == "taken" else messages.LINK_INVALID)


def _booking_link(ctx, chat_id, sender):
    """/pesan, lama /booking (ARD 27 K2): hanya admin tertaut di chat pribadinya. Semua yang lain dibalas sama, tanpa membocorkan."""
    admin = admin_telegram.linked_admin(ctx.conn, sender["id"], chat_id)
    if admin is None:
        return ctx.send(chat_id, messages.NOT_AVAILABLE)
    base = ctx.settings.public_base_url
    if not base.startswith("https://"):
        return ctx.send(chat_id, messages.BOOKING_UNAVAILABLE)
    token = admin_telegram.issue_login_token(ctx.conn, ctx.now, admin["id"])
    button = {"text": messages.BOOKING_BUTTON, "url": f"{base}/api/admin/telegram-login/{token}"}
    ctx.send(chat_id, messages.BOOKING_LINK, {"inline_keyboard": [[button]]})


def _selesai(ctx, driver, chat_id):
    rows = bookings.running_for_driver(ctx.conn, driver["id"], ctx.now)
    if not rows:
        ctx.send(chat_id, messages.NONE_RUNNING)
    elif len(rows) == 1:
        _close(ctx, driver, chat_id, rows[0]["id"])
    else:
        buttons = [[{"text": messages.button_label(r), "callback_data": f"done:{r['id']}"}] for r in rows[:_MAX_BUTTONS]]
        buttons.append([{"text": "Batal", "callback_data": "cancel"}])
        text = messages.PICK
        if len(rows) > _MAX_BUTTONS:
            text += "\n" + messages.PICK_MORE.format(n=len(rows) - _MAX_BUTTONS)
        ctx.send(chat_id, text, {"inline_keyboard": buttons})


def _close(ctx, driver, chat_id, booking_id):
    try:
        bookings.complete(
            ctx.conn, Actor.driver(driver["id"], driver["name"]), ctx.now, ctx.notifier, booking_id,
            owner_driver_id=driver["id"],
        )
    except AppError as exc:
        row = bookings._get(ctx.conn, booking_id) if exc.code != "not_found" else None
        if row is None:
            ctx.send(chat_id, messages.DONE_UNKNOWN)
        elif exc.code == "booking_not_started":
            ctx.send(chat_id, messages.DONE_NOT_STARTED)
        elif row["status"] == "pending":
            ctx.send(chat_id, messages.DONE_PENDING)
        else:
            ctx.send(chat_id, messages.DONE_ALREADY.format(state=_STATE_LABELS.get(row["status"], "Selesai")))
        return
    ctx.send(chat_id, messages.done_text(bookings._get(ctx.conn, booking_id)))


def _callback(ctx, query):
    ctx.out.append(("answer", query.get("id")))
    sender, message = _obj(query.get("from")), _obj(query.get("message"))
    chat_id = _obj(message.get("chat")).get("id")
    if not isinstance(sender.get("id"), int):
        return
    data = query.get("data")
    m = _ADMIN_DATA.match(data) if isinstance(data, str) else None
    if m:
        admin = admin_telegram.linked_admin(ctx.conn, sender["id"], chat_id)
        if admin is not None:
            lines = str(message.get("text") or "").split("\n")
            reason = next((l[len(messages.REASON_PREFIX):] for l in lines if l.startswith(messages.REASON_PREFIX)), "")
            _admin_act(ctx, chat_id, admin, m[1], int(m[2]), reason[:messages.CANCEL_REASON_MAX] if m[1] == "cancel" else "")
        return
    driver = _linked_driver(ctx.conn, sender["id"])
    if driver is None or chat_id != driver["telegram_chat_id"]:
        return
    m = _DONE_DATA.match(data) if isinstance(data, str) else None
    if m:
        _close(ctx, driver, chat_id, int(m[1]))


def _group(ctx, msg, chat_id, user_id):
    cmd, arg = parse_command(msg["text"], ctx.settings.telegram_bot_username)
    if cmd is None:
        return
    if cmd == "oke":
        return ctx.send(chat_id, messages.OKE_GROUP)
    if cmd in _RESERVED:
        return
    admin = ctx.conn.execute(
        "SELECT id, email FROM admin WHERE telegram_user_id = ? AND is_active = 1 AND role = 'admin'", (user_id,)
    ).fetchone()
    if admin is None:
        return
    driver = ctx.conn.execute(
        "SELECT d.id, d.name, d.is_active, d.is_on_leave, l.driver_id AS linked FROM driver d "
        "LEFT JOIN driver_telegram_link l ON l.driver_id = d.id WHERE d.command_alias = ?",
        (cmd,),
    ).fetchone()
    if driver is None:
        return ctx.send(chat_id, "Kode driver tidak dikenal.")
    if not driver["is_active"] or driver["is_on_leave"]:
        return ctx.send(chat_id, f"{_esc(driver['name'])} tidak bisa dipesan (nonaktif atau sedang cuti).")
    if driver["linked"] is None:
        return ctx.send(chat_id, f"{_esc(driver['name'])} belum terhubung ke Telegram, belum bisa menerima pesanan dari grup.")
    hint = messages.FORMAT_HINT.format(alias=cmd)
    try:
        data = _parse_booking(ctx, arg, driver["id"])
    except _Unreadable as exc:
        return ctx.send(chat_id, f"{_esc(str(exc))}\n{_esc(hint)}")
    try:
        created = bookings.create(
            ctx.conn, Actor.admin(admin["id"], admin["email"]), ctx.now, ctx.notifier, data,
            status="pending", source="telegram_group",
        )
    except AppError as exc:
        if exc.code == "booking_overlap":
            return ctx.send(chat_id, messages.GROUP_OVERLAP.format(name=_esc(driver["name"])))
        return ctx.send(chat_id, f"{_esc(_BOOKING_ERRORS.get(exc.code, exc.message))}\n{_esc(hint)}")
    what = messages.summary(bookings._get(ctx.conn, created["booking"]["id"]))
    ctx.send(chat_id, messages.GROUP_RECORDED.format(name=_esc(driver["name"]), what=what))


def _esc(text):
    return messages.escape(text)


def _parse_booking(ctx, arg, driver_id):
    parts = [p.strip() for p in arg.split(";")]
    missing = [label for label, value in zip(("tujuan", "waktu", "pemesan", "Divisi"), parts + [""] * 4) if not value]
    if missing:
        raise _Unreadable("Data kurang: " + ", ".join(missing) + ".")
    destination, when, requester, division, notes = parts[0], parts[1], parts[2], parts[3], ";".join(parts[4:]).strip()
    if len(destination) > 200 or len(requester) > 100 or len(notes) > 500:
        raise _Unreadable("Tujuan maksimal 200 karakter, pemesan 100, catatan 500.")
    row = ctx.conn.execute(
        "SELECT id FROM division WHERE is_active = 1 AND lower(name) = lower(?)", (division,)
    ).fetchone()
    if row is None:
        names = [r["name"] for r in ctx.conn.execute("SELECT name FROM division WHERE is_active = 1 ORDER BY sort_order, name")]
        raise _Unreadable("Divisi tidak dikenal. Pilihan: " + ", ".join(names) + ".")
    start_date, start_time, end_date, end_time = _parse_when(when, ctx.now.astimezone(WIB).date())
    return {
        "driver_id": driver_id, "requester_name": requester, "division_id": row["id"], "destination": destination,
        "notes": notes or None, "schedule_type": "per_jam", "start_date": start_date, "end_date": end_date,
        "start_time": start_time, "end_time": end_time,
    }


def _parse_when(text, today):
    m = _WHEN.match(text.strip())
    if not m:
        raise _Unreadable("Tanggal dan jam tidak terbaca.")
    start_date = _parse_date(m["d1"], today)
    if m["t2"] is None:
        return start_date, _parse_time(m["t1"]), None, None
    end_date = _parse_date(m["d2"], today) if m["d2"] else start_date
    end_time = time.max if m["t2"] in ("24:00", "24.00") else _parse_time(m["t2"])
    return start_date, _parse_time(m["t1"]), end_date, end_time


def _parse_time(text):
    hour, minute = re.split(r"[:.]", text)
    try:
        return time(int(hour), int(minute))
    except ValueError:
        raise _Unreadable("Jam tidak terbaca.") from None


def _dated(year, month, day, today):
    """Tanggal tanpa tahun yang sudah lewat tahun ini dibaca sebagai tahun depan ("5 Jan" dikirim di Desember)."""
    if year:
        return date(int(year), month, day)
    result = date(today.year, month, day)
    return result if result >= today else date(today.year + 1, month, day)


def _parse_date(text, today):
    text = " ".join(text.lower().replace(",", " ").split())
    offsets = {"hari ini": 0, "besok": 1, "lusa": 2}
    try:
        if text in offsets:
            return today + timedelta(days=offsets[text])
        if m := re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", text):
            return date(int(m[1]), int(m[2]), int(m[3]))
        if m := re.fullmatch(r"(\d{1,2})/(\d{1,2})(?:/(\d{4}))?", text):
            return _dated(m[3], int(m[2]), int(m[1]), today)
        if (m := re.fullmatch(r"(\d{1,2}) ([a-z]+)\.?(?: (\d{4}))?", text)) and m[2][:3] in _MONTHS:
            return _dated(m[3], _MONTHS[m[2][:3]], int(m[1]), today)
    except ValueError:
        pass
    raise _Unreadable("Tanggal tidak terbaca.")


def _replied_booking(ctx, msg, chat_id, driver):
    """Pesanan dari pesan bot yang dibalas driver, atau None. Hanya pesan privat milik driver itu yang dihitung."""
    replied = _obj(msg.get("reply_to_message")).get("message_id")
    if replied is None:
        return None
    hit = ctx.conn.execute(
        "SELECT booking_id FROM telegram_message WHERE to_group = 0 AND admin_id IS NULL AND chat_id = ? "
        "AND telegram_message_id = ? AND driver_id = ? ORDER BY id DESC LIMIT 1",
        (chat_id, replied, driver["id"]),
    ).fetchone()
    return bookings._get(ctx.conn, hit["booking_id"]) if hit else None


def _stale_reply(ctx, msg, chat_id, booking):
    """Balasan ke pesan yang mendahului penawaran jadwal terbaru (JAPRI-201). Penawaran = Konfirmasi Pesanan dan
    Jadwal Diubah; pengingat dan Pesanan Diubah mengulang atau tidak menyentuh jadwal, jadi tidak menggantikannya."""
    replied = _obj(msg.get("reply_to_message")).get("message_id")
    row = ctx.conn.execute(
        "SELECT id FROM telegram_message WHERE to_group = 0 AND admin_id IS NULL AND chat_id = ? "
        "AND telegram_message_id = ? AND booking_id = ? ORDER BY id DESC LIMIT 1", (chat_id, replied, booking["id"])).fetchone()
    if row is None:
        return False
    offer = ctx.conn.execute(
        "SELECT MAX(id) FROM telegram_message WHERE to_group = 0 AND admin_id IS NULL AND chat_id = ? AND booking_id = ? "
        "AND status != 'skipped' AND (text LIKE '<b>Konfirmasi Pesanan%' OR text LIKE '<b>Jadwal Diubah%')",
        (chat_id, booking["id"])).fetchone()[0]
    return offer is not None and row["id"] < offer


def _oke(ctx, msg, chat_id, driver):
    """/oke di chat privat (ADR-010). Hanya dari akun tertaut di chat tertautnya, dan hanya pesanan milik driver itu."""
    if chat_id != driver["telegram_chat_id"]:
        return
    booking = _replied_booking(ctx, msg, chat_id, driver)
    if booking is not None and booking["status"] == "pending" and _stale_reply(ctx, msg, chat_id, booking):
        return ctx.send(chat_id, messages.OKE_STALE)
    if booking is None:
        pending = bookings.open_pending(ctx.conn, ctx.now, driver["id"])
        if not pending:
            late = ctx.conn.execute("SELECT 1 FROM booking WHERE driver_id = ? AND status = 'pending'", (driver["id"],)).fetchone()
            return ctx.send(chat_id, messages.OKE_PAST if late else messages.OKE_NONE)
        if len(pending) > 1:
            return ctx.send(chat_id, messages.OKE_PICK)
        booking = bookings._get(ctx.conn, pending[0]["id"])
    if booking["status"] == "cancelled":
        return ctx.send(chat_id, messages.OKE_CANCELLED)
    if booking["status"] != "pending":
        return ctx.send(chat_id, messages.OKE_ALREADY)
    try:
        bookings.confirm(
            ctx.conn, Actor.driver(driver["id"], driver["name"]), ctx.now, ctx.notifier, booking["id"],
            owner_driver_id=driver["id"],
        )
    except AppError as exc:
        reasons = {"booking_overlap": messages.OKE_OVERLAP, "weekly_category_limit": messages.OKE_WEEKLY,
                   "booking_schedule_passed": messages.OKE_PAST}
        return ctx.send(chat_id, reasons.get(exc.code, messages.OKE_ALREADY))
    ctx.send(chat_id, messages.OKE_DONE.format(what=messages.summary(bookings._get(ctx.conn, booking["id"]))))


def _cancel(ctx, msg, chat_id, driver, arg):
    """/cancel <alasan> di chat privat (ADR-012): hanya pesanan pending atau Terjadwal milik driver itu."""
    if chat_id != driver["telegram_chat_id"]:
        return
    reason = (arg or "").strip()
    if not reason:
        return ctx.send(chat_id, messages.CANCEL_NEED_REASON)
    if len(reason) > messages.CANCEL_REASON_MAX:
        return ctx.send(chat_id, messages.CANCEL_TOO_LONG)
    booking = _replied_booking(ctx, msg, chat_id, driver)
    if booking is None:
        rows = sorted(
            bookings.open_pending(ctx.conn, ctx.now, driver["id"]) + ctx.conn.execute(
                bookings._SELECT + " WHERE b.driver_id = ? AND b.status = 'active' AND b.start_at > ?",
                (driver["id"], to_db(ctx.now))).fetchall(),
            key=lambda r: (r["start_at"], r["id"]))
        if not rows:
            return ctx.send(chat_id, messages.CANCEL_NONE)
        if len(rows) > 1:
            return ctx.send(chat_id, messages.CANCEL_PICK)
        booking = bookings._get(ctx.conn, rows[0]["id"])
    try:
        bookings.cancel(
            ctx.conn, Actor.driver(driver["id"], driver["name"]), ctx.now, ctx.notifier, booking["id"], reason,
            owner_driver_id=driver["id"],
        )
    except AppError as exc:
        row = bookings._get(ctx.conn, booking["id"])
        if exc.code == "booking_running":
            return ctx.send(chat_id, messages.CANCEL_RUNNING)
        return ctx.send(chat_id, messages.CANCEL_ALREADY.format(state=_STATE_LABELS.get(row["status"], "Dibatalkan")))
    ctx.send(chat_id, messages.CANCEL_OK.format(what=messages.summary(bookings._get(ctx.conn, booking["id"]))))


def _tolak(ctx, msg, chat_id, driver, arg):
    """/tolak <alasan> (PRD 19 U17): hanya pesanan yang belum di-/oke, satu pesanan (satu tanggal) per perintah."""
    if chat_id != driver["telegram_chat_id"]:
        return
    reason = " ".join((arg or "").split())
    limit = messages.CANCEL_REASON_MAX - len(messages.TOLAK_REASON_PREFIX)
    if not reason:
        return ctx.send(chat_id, messages.TOLAK_NEED_REASON)
    if len(reason) > limit:
        return ctx.send(chat_id, messages.TOLAK_TOO_LONG.format(n=limit))
    booking = _replied_booking(ctx, msg, chat_id, driver)
    if booking is None:
        rows = bookings.open_pending(ctx.conn, ctx.now, driver["id"])
        if not rows:
            return ctx.send(chat_id, messages.TOLAK_NONE)
        if len(rows) > 1:
            return ctx.send(chat_id, messages.TOLAK_PICK)
        booking = bookings._get(ctx.conn, rows[0]["id"])
    try:
        bookings.cancel(
            ctx.conn, Actor.driver(driver["id"], driver["name"]), ctx.now, ctx.notifier, booking["id"],
            messages.TOLAK_REASON_PREFIX + reason, owner_driver_id=driver["id"], only_pending=True,
        )
    except AppError:
        return ctx.send(chat_id, messages.TOLAK_NOT_PENDING)
    ctx.send(chat_id, messages.TOLAK_OK.format(what=messages.summary(bookings._get(ctx.conn, booking["id"]))))


def _jadwal(ctx, chat_id, driver):
    if chat_id != driver["telegram_chat_id"]:
        return
    rows = bookings.upcoming_for_driver(ctx.conn, driver["id"], ctx.now)
    if not rows:
        return ctx.send(chat_id, messages.JADWAL_NONE)
    ctx.send(chat_id, messages.schedule_text(
        [(row, bookings.STATUS_LABELS[bookings.derive(row, ctx.now)[0]]) for row in rows]))
