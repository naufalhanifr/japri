import re

from . import audit, auth, telegram_link
from .db import transaction
from .errors import AppError
from .timeutil import to_db, to_wib_iso

_PHONE = re.compile(r"^\+?[0-9]{8,15}$")
_ALIAS = re.compile(r"^[a-z0-9_]{1,32}$")
RESERVED_ALIASES = ("oke", "selesai", "start", "help", "cancel", "jadwal", "tolak")
_AUDIT_FIELDS = ("name", "phone", "vehicle_type", "vehicle_plate", "is_active", "is_on_leave", "command_alias", "earliest_start_time")

_SELECT = (
    "SELECT d.*, l.linked_at, l.telegram_name, l.telegram_username, "
    "(SELECT COUNT(*) FROM booking b WHERE b.driver_id = d.id AND b.status = 'active') AS open_bookings_count, "
    "EXISTS (SELECT 1 FROM driver_login g WHERE g.driver_id = d.id) AS has_login "
    "FROM driver d LEFT JOIN driver_telegram_link l ON l.driver_id = d.id"
)


def _invalid(field, code, message):
    return AppError(422, code, message, [{"field": field, "reason": code}])


def _clean_phone(value):
    phone = re.sub(r"[\s-]", "", value)
    if not _PHONE.match(phone):
        raise _invalid("phone", "phone_invalid", "Nomor telepon tidak valid.")
    return phone


def _clean_alias(value):
    alias = value.strip().lower()
    if not _ALIAS.match(alias):
        raise _invalid("command_alias", "alias_invalid", "Kode perintah hanya huruf kecil, angka, dan garis bawah (maksimal 32).")
    if alias in RESERVED_ALIASES:
        raise _invalid("command_alias", "alias_invalid", "Kode perintah ini dipakai bot: " + ", ".join(RESERVED_ALIASES) + ".")
    return alias


def _alias_taken(conn, alias, exclude_id=None):
    return alias in RESERVED_ALIASES or conn.execute(
        "SELECT 1 FROM driver WHERE command_alias = ? AND id IS NOT ?", (alias, exclude_id)
    ).fetchone() is not None


def _plate_warnings(conn, plate, exclude_id=None):
    """S9: plat yang sudah dipakai driver lain (termasuk nonaktif) hanya diperingatkan, tidak ditolak."""
    taken = conn.execute(
        "SELECT 1 FROM driver WHERE UPPER(TRIM(vehicle_plate)) = ? AND id IS NOT ?", (plate, exclude_id)
    ).fetchone()
    return ["plate_duplicate"] if taken else []


def _alias_from_name(conn, name):
    base = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")[:24] or "driver"
    alias, n = base, 1
    while _alias_taken(conn, alias):
        n += 1
        alias = f"{base}{n}"
    return alias


def _snapshot(row):
    snap = {k: row[k] for k in _AUDIT_FIELDS}
    snap["is_active"] = bool(snap["is_active"])
    snap["is_on_leave"] = bool(snap["is_on_leave"])
    return snap


def _state(row, running):
    if row["is_on_leave"]:
        return "cuti"
    return "sedang_jalan" if running else "standby"


def states(conn, now):
    """Status tiga nilai (FR-15) untuk driver aktif saja. Dihitung saat dibaca, hanya Cuti yang tersimpan."""
    rows = conn.execute(
        "SELECT d.id, d.is_on_leave, EXISTS (SELECT 1 FROM booking b WHERE b.driver_id = d.id "
        "AND b.status = 'active' AND b.start_at <= ?) AS running FROM driver d WHERE d.is_active = 1",
        (to_db(now),),
    ).fetchall()
    return {r["id"]: _state(r, r["running"]) for r in rows}


def _view(row, state):
    linked = row["linked_at"] is not None
    return {
        "id": row["id"],
        "name": row["name"],
        "vehicle_type": row["vehicle_type"],
        "vehicle_plate": row["vehicle_plate"],
        "is_active": bool(row["is_active"]),
        "is_on_leave": bool(row["is_on_leave"]),
        "command_alias": row["command_alias"],
        "earliest_start_time": row["earliest_start_time"],
        "state": state,
        "telegram": {
            "linked": linked,
            "linked_at": to_wib_iso(row["linked_at"]) if linked else None,
            "display_name": row["telegram_name"],
            "username": row["telegram_username"],
        },
        "open_bookings_count": row["open_bookings_count"],
        "has_login": bool(row["has_login"]),
        "created_at": to_wib_iso(row["created_at"]),
        "updated_at": to_wib_iso(row["updated_at"]),
    }


def chat_url(conn, driver_id):
    row = conn.execute("SELECT phone FROM driver WHERE id = ?", (driver_id,)).fetchone()
    if row is None:
        raise AppError(404, "driver_not_found", "Driver tidak ditemukan.")
    phone = row["phone"] or ""
    if not phone:
        raise AppError(404, "driver_phone_missing", "Driver belum punya nomor telepon.")
    digits = phone.lstrip("+")
    return "https://wa.me/" + ("62" + digits[1:] if digits.startswith("0") else digits)


def grab_contact_url(settings):
    if not settings.grab_contact_telegram:
        raise AppError(404, "grab_contact_missing", "Kontak Grab Bisnis belum diatur.")
    return "https://t.me/" + settings.grab_contact_telegram


def _load(conn, driver_id, now):
    row = conn.execute(_SELECT + " WHERE d.id = ?", (driver_id,)).fetchone()
    if row is None:
        raise AppError(404, "not_found", "Driver tidak ditemukan.")
    return _view(row, states(conn, now).get(driver_id))


def get(conn, driver_id, now):
    return _load(conn, driver_id, now)


def list_all(conn, now, is_active=None, telegram_linked=None):
    where, params = [], []
    if is_active is not None:
        where.append("d.is_active = ?")
        params.append(int(is_active))
    if telegram_linked is not None:
        where.append("l.driver_id IS NOT NULL" if telegram_linked else "l.driver_id IS NULL")
    sql = _SELECT + (" WHERE " + " AND ".join(where) if where else "") + " ORDER BY d.name, d.id"
    state = states(conn, now)
    items = [_view(r, state.get(r["id"])) for r in conn.execute(sql, params)]
    counts = list(state.values())
    summary = {
        "running": counts.count("sedang_jalan"),
        "standby": counts.count("standby"),
        "on_leave": counts.count("cuti"),
    }
    return {"items": items, "summary": summary}


def create(conn, actor, now, data):
    """Kembalikan (AdminDriver, warnings)."""
    npp, password_hash = auth.prepare_driver_login(data.get("npp"), data.get("temporary_password"))
    phone = _clean_phone(data["phone"])
    plate = data["vehicle_plate"].strip().upper()
    with transaction(conn):
        if data.get("command_alias"):
            alias = _clean_alias(data["command_alias"])
            if _alias_taken(conn, alias):
                raise _invalid("command_alias", "alias_taken", "Kode perintah sudah dipakai driver lain.")
        else:
            alias = _alias_from_name(conn, data["name"])
        warnings = _plate_warnings(conn, plate)
        stamp = to_db(now)
        cur = conn.execute(
            "INSERT INTO driver (name, phone, vehicle_type, vehicle_plate, command_alias, earliest_start_time, created_at, updated_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
            (data["name"], phone, data["vehicle_type"], plate, alias, data.get("earliest_start_time"), stamp, stamp),
        )
        driver_id = cur.lastrowid
        row = conn.execute("SELECT * FROM driver WHERE id = ?", (driver_id,)).fetchone()
        audit.write(
            conn, actor=actor, entity_type="driver", entity_id=driver_id, action="create", now=now,
            after=_snapshot(row),
        )
        auth.set_driver_login(conn, actor, now, driver_id, npp, password_hash)
    return _load(conn, driver_id, now), warnings


def update(conn, actor, now, driver_id, changes):
    """Kembalikan (AdminDriver, warnings). Tanpa perubahan nilai: tidak menulis apa pun dan tidak ada audit."""
    changes = dict(changes)  # sandi tidak boleh ikut ke snapshot atau audit
    npp, password_hash = auth.prepare_driver_login(changes.pop("npp", None), changes.pop("temporary_password", None))
    with transaction(conn):
        row = conn.execute("SELECT * FROM driver WHERE id = ?", (driver_id,)).fetchone()
        if row is None:
            raise AppError(404, "not_found", "Driver tidak ditemukan.")
        before = _snapshot(row)
        after = dict(before)
        after.update(changes)
        if "phone" in changes:
            after["phone"] = _clean_phone(changes["phone"])
        if "vehicle_plate" in changes:
            after["vehicle_plate"] = changes["vehicle_plate"].strip().upper()
        if "command_alias" in changes:
            after["command_alias"] = _clean_alias(changes["command_alias"])
            if after["command_alias"] != before["command_alias"] and _alias_taken(conn, after["command_alias"], driver_id):
                raise _invalid("command_alias", "alias_taken", "Kode perintah sudah dipakai driver lain.")
        warnings = []
        auth.set_driver_login(conn, actor, now, driver_id, npp, password_hash)
        if before["is_active"] and not after["is_active"]:
            conn.execute("DELETE FROM driver_session WHERE driver_id = ?", (driver_id,))
        if after != before:
            if after["vehicle_plate"] != before["vehicle_plate"]:
                warnings += _plate_warnings(conn, after["vehicle_plate"], driver_id)
            conn.execute(
                "UPDATE driver SET name = ?, phone = ?, vehicle_type = ?, vehicle_plate = ?, is_active = ?, "
                "is_on_leave = ?, command_alias = ?, earliest_start_time = ?, updated_at = ? WHERE id = ?",
                (
                    after["name"], after["phone"], after["vehicle_type"], after["vehicle_plate"],
                    int(after["is_active"]), int(after["is_on_leave"]), after["command_alias"],
                    after["earliest_start_time"], to_db(now), driver_id,
                ),
            )
            audit.write(
                conn, actor=actor, entity_type="driver", entity_id=driver_id, action="update", now=now,
                before=before, after=after,
            )
            if before["is_active"] and not after["is_active"]:
                telegram_link.revoke(conn, actor, now, driver_id)
                open_count = conn.execute(
                    "SELECT COUNT(*) FROM booking WHERE driver_id = ? AND status = 'active'", (driver_id,)
                ).fetchone()[0]
                if open_count:
                    warnings.append("has_open_bookings")
    return _load(conn, driver_id, now), warnings
