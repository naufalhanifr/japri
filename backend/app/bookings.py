from datetime import date, datetime, time, timedelta

from . import audit, destination_catalog, divisions
from .db import transaction
from .errors import AppError
from .timeutil import WIB, from_db, to_db, to_wib_iso, wib_date, wib_day_range_utc

WORK_START = time(7, 30)
# Selesai 16:30 setiap hari kecuali Jumat 17:00 (keputusan pengguna 2026-12-06, mengganti ARD 25 J3).
WORK_END = time(16, 30)
WORK_END_FRIDAY = time(17, 0)


def work_hours(day):
    return WORK_START, WORK_END_FRIDAY if day.weekday() == 4 else WORK_END


# Batas atas "tanpa jam selesai". Format sama dengan to_db supaya bisa dibandingkan sebagai teks.
MAX_END = "9999-12-31T23:59:59Z"
# Akhir efektif untuk filter rentang (ARD 14.2 butir 5): booking aktif tanpa jam selesai tidak pernah berakhir,
# yang sudah ditutup berakhir saat ditutup.
EFFECTIVE_END = (
    "(CASE WHEN b.end_at IS NOT NULL THEN b.end_at WHEN b.status IN ('active', 'pending') THEN '" + MAX_END + "' "
    "ELSE MAX(b.start_at, COALESCE(b.completed_at, b.cancelled_at, b.start_at)) END)"
)
# Akhir sebenarnya untuk timeline dan ekspor (PRD 16 R6): selesai berhenti di completed_at, yang masih berjalan
# melewati jadwal memanjang sampai :now.
ACTUAL_END = (
    "(CASE WHEN b.status = 'completed' THEN MAX(b.start_at, COALESCE(b.completed_at, b.end_at, b.start_at)) "
    "WHEN b.status = 'active' AND b.start_at <= :now AND b.end_at IS NOT NULL THEN MAX(b.end_at, :now) "
    "ELSE " + EFFECTIVE_END + " END)"
)
MIN_DATE = date(2000, 1, 1)
MAX_DATE = date(2100, 12, 31)
STATUS_LABELS = {
    "terjadwal": "Terkonfirmasi",  # PRD 18 T8: hanya label tampilan, nilai kode dan API tetap "terjadwal"
    "berjalan": "Sedang Jalan",
    "selesai": "Selesai",
    "dibatalkan": "Dibatalkan",
    "menunggu_konfirmasi": "Menunggu Konfirmasi",
}
_AUDIT_FIELDS = (
    "driver_id", "requester_name", "requester_employee_id", "division_id", "destination", "category_id", "location_id", "notes", "schedule_type", "start_at", "end_at",
    "status", "source", "ack_at", "completed_at", "cancelled_at", "cancelled_by", "cancel_reason",
)
_EDITABLE = ("driver_id", "requester_name", "division_id", "destination", "category_id", "location_id", "notes", "schedule_type")

# Segmen jam per hari sebagai "start|end;..." (kolom segs); kosong untuk satu hari dan data lama.
SEGS = ("(SELECT group_concat(x, ';') FROM (SELECT start_at || '|' || coalesce(end_at, '') AS x FROM booking_segment s "
        "WHERE s.booking_id = b.id ORDER BY s.start_at)) AS segs")

_SELECT = (
    "SELECT b.*, dv.name AS division_name, d.name AS driver_name, d.vehicle_type, d.vehicle_plate, "
    "d.is_active AS driver_is_active, a.display_name AS admin_name, a.role AS creator_role, dc.name AS category_name, "
    "(SELECT m.status FROM telegram_message m WHERE m.booking_id = b.id ORDER BY m.id DESC LIMIT 1) AS tg_status, "
    "(SELECT m.error_code FROM telegram_message m WHERE m.booking_id = b.id ORDER BY m.id DESC LIMIT 1) AS tg_error_code, "
    + SEGS +
    " FROM booking b "
    "JOIN driver d ON d.id = b.driver_id JOIN division dv ON dv.id = b.division_id "
    "JOIN admin a ON a.id = b.created_by_admin_id LEFT JOIN destination_category dc ON dc.id = b.category_id"
)
_STATUS_SQL = {
    "terjadwal": "(b.status = 'active' AND b.start_at > :now)",
    "berjalan": "(b.status = 'active' AND b.start_at <= :now)",
    "selesai": "b.status = 'completed'",
    "dibatalkan": "b.status = 'cancelled'",
    "menunggu_konfirmasi": "b.status = 'pending'",
}


def derive(row, now):
    """Status tampil dan penanda overdue (SA 2.9). Dihitung saat dibaca, tanpa job."""
    stamp = to_db(now)
    if row["status"] == "active":
        started = row["start_at"] <= stamp
        return ("berjalan" if started else "terjadwal"), started and row["end_at"] is not None and row["end_at"] <= stamp
    return {"pending": "menunggu_konfirmasi", "completed": "selesai", "cancelled": "dibatalkan"}[row["status"]], False


def _iso(value):
    return to_wib_iso(value) if value else None


def segments_list(raw):
    """Segmen (start, end) dalam format database, urut mulai. End None untuk hari tanpa jam selesai (PRD 18 T3)."""
    return [(s, e or None) for s, e in (pair.split("|") for pair in raw.split(";"))] if raw else []


def _day_slots(raw):
    """Jam per hari (PRD 17 S4) dari kolom `segs` _SELECT, untuk pesanan lintas hari saja."""
    out = []
    for pair in raw.split(";"):
        start_v, end_v = pair.split("|")
        start = from_db(start_v).astimezone(WIB)
        end = from_db(end_v).astimezone(WIB) if end_v else None
        clock = None if end is None else "24:00" if end.time() == time(0) else f"{end:%H:%M}"
        out.append({"date": start.date().isoformat(), "start": f"{start:%H:%M}", "end": clock})
    return out


def view(row, now):
    status, overdue = derive(row, now)
    return {
        "id": row["id"],
        "driver": {
            "id": row["driver_id"],
            "name": row["driver_name"],
            "vehicle_type": row["vehicle_type"],
            "vehicle_plate": row["vehicle_plate"],
            "is_active": bool(row["driver_is_active"]),
        },
        "requester_name": row["requester_name"],
        "requester_employee_id": row["requester_employee_id"],
        "division": row["division_name"],
        "division_id": row["division_id"],
        "destination": row["destination"],
        "category_id": row["category_id"],
        "category_name": row["category_name"],
        "location_id": row["location_id"],
        "notes": row["notes"],
        "schedule_type": row["schedule_type"],
        "day_slots": _day_slots(row["segs"]) if row["segs"] else None,
        "start_at": to_wib_iso(row["start_at"]),
        "end_at": _iso(row["end_at"]),
        "status": status,
        "status_label": STATUS_LABELS[status],
        "overdue": overdue,
        "source": row["source"],
        "ack_at": _iso(row["ack_at"]),
        "created_by": {"id": row["created_by_admin_id"], "name": row["admin_name"], "role": row["creator_role"]},
        "created_at": to_wib_iso(row["created_at"]),
        "updated_at": to_wib_iso(row["updated_at"]),
        "completed_at": _iso(row["completed_at"]),
        "cancelled_at": _iso(row["cancelled_at"]),
        "cancelled_by": row["cancelled_by"],
        "cancel_reason": row["cancel_reason"],
        "telegram": {"status": row["tg_status"], "error_code": row["tg_error_code"]} if row["tg_status"] else None,
    }


def _snapshot(row):
    return {k: row[k] for k in _AUDIT_FIELDS}


def _bad_request(code, message, field=None):
    return AppError(422, code, message, [{"field": field, "reason": code}] if field else [])


def check_date(value, field):
    if not MIN_DATE <= value <= MAX_DATE:
        raise _bad_request("date_out_of_bounds", f"Tanggal harus antara {MIN_DATE} dan {MAX_DATE}.", field)


def _invalid(reason, message, field):
    return AppError(422, "validation_error", message, [{"field": field, "reason": reason}])


def _at(day, clock):
    """`time.max` mewakili 24:00 (PRD 20 V3): 00:00 WIB esok harinya."""
    if clock == time.max:
        return datetime.combine(day + timedelta(days=1), time(0), tzinfo=WIB)
    return datetime.combine(day, clock.replace(second=0, microsecond=0), tzinfo=WIB)


def _end_parts(end):
    """Kebalikan `_at`: (tanggal, jam) selesai; 00:00 dibaca sebagai 24:00 hari sebelumnya."""
    if end is None:
        return None, None
    if end.time() == time(0):
        return end.date() - timedelta(days=1), time.max
    return end.date(), end.time()


def _check_clock(value, field, *, start, current=None, minutes=True):
    """Aturan jam di satu tempat untuk semua pintu (API dan bot): menit 00/30, mulai paling awal 01:00.
    Jam yang sama dengan jam pesanan sekarang (`current`) tidak diperiksa: pesanan lama boleh diubah tanpa menyentuh jam.
    `minutes=False` (riwayat: jam aktual) membebaskan aturan menit."""
    if current is not None and value == current:
        return
    if start and value < time(1, 0):
        raise _invalid("start_too_early", "Jam mulai paling awal 01:00.", field)
    if minutes and value != time.max and value.minute not in (0, 30):
        raise _invalid("time_step_invalid", "Jam harus kelipatan 30 menit, misalnya 09:00 atau 09:30.", field)


def span(start_date, start_time, end_date, end_time, schedule_type="per_jam", current=None, minutes=True):
    """Tanggal dan jam WIB dari admin menjadi (start, end) UTC. `end` None berarti jam selesai belum diketahui.

    full_day: jam selalu jam kerja menurut hari, jadi jam dari klien ditolak. per_jam: jam selesai dan tanggal
    selesai diisi bersama atau dikosongkan bersama.
    """
    check_date(start_date, "start_date")
    if schedule_type == "full_day":
        for field, value in (("start_time", start_time), ("end_time", end_time)):
            if value is not None:
                raise _invalid("full_day_time_fixed", "Full day memakai jam kerja driver, jam tidak perlu dikirim.", field)
        end_date = end_date or start_date
        # Multi-hari (PRD 16 R5): mulai jam kerja hari pertama, selesai jam kerja hari terakhir.
        start_time, end_time = work_hours(start_date)[0], work_hours(end_date)[1]
    else:
        if start_time is None:
            raise _invalid("required", "Jam mulai wajib diisi.", "start_time")
        current = current or {}
        _check_clock(start_time, "start_time", start=True, current=current.get("start_time"), minutes=minutes)
        if end_time is not None:
            _check_clock(end_time, "end_time", start=False, current=current.get("end_time"), minutes=minutes)
        if (end_date is None) != (end_time is None):
            raise _invalid("end_incomplete", "Tanggal selesai dan jam selesai diisi bersama atau dikosongkan bersama.", "end_time")
    start = datetime.combine(start_date, start_time.replace(second=0, microsecond=0), tzinfo=WIB)
    if end_date is None:
        return to_db(start), None
    check_date(end_date, "end_date")
    end = _at(end_date, end_time)
    if end <= start:
        raise _bad_request("invalid_range", "Waktu selesai harus setelah waktu mulai.", "end_time")
    return to_db(start), to_db(end)


def schedule(start_date, start_time, end_date, end_time, schedule_type="per_jam", day_slots=None, current=None, minutes=True):
    """Jadwal lengkap (start_at, end_at, segmen). Segmen None untuk satu hari; untuk lintas hari daftar (start, end)
    per hari (PRD 17 S4). Full day memakai jam kerja tiap hari; per jam memakai `day_slots`, satu entri per tanggal."""
    if end_date is None or end_date == start_date:
        if day_slots:
            raise _invalid("day_slots_not_allowed", "Jam per hari hanya untuk pesanan lebih dari satu hari.", "day_slots")
        start_at, end_at = span(start_date, start_time, end_date, end_time, schedule_type, current, minutes)
        return start_at, end_at, None
    check_date(start_date, "start_date")
    check_date(end_date, "end_date")
    if end_date < start_date:
        raise _bad_request("invalid_range", "Tanggal selesai tidak boleh sebelum tanggal mulai.", "end_date")
    days = (end_date - start_date).days + 1
    if days > MAX_SPAN_DAYS:
        raise _bad_request("range_too_long", f"Pesanan maksimal {MAX_SPAN_DAYS} hari.", "end_date")
    if schedule_type == "full_day":
        if start_time is not None or end_time is not None or day_slots:
            raise _invalid("full_day_time_fixed", "Full day memakai jam kerja driver, jam tidak perlu dikirim.", "start_time")
        windows = [(d, *work_hours(d)) for d in _each_day(start_date, end_date)]
    else:
        if start_time is not None or end_time is not None:
            raise _invalid("time_per_day", "Pesanan lebih dari satu hari memakai jam sendiri untuk tiap hari.", "start_time")
        if not day_slots:
            raise _invalid("day_slots_required", "Isi jam mulai dan selesai untuk tiap hari.", "day_slots")
        old = (current or {}).get("day_slots", {})
        for slot in day_slots:
            old_start, old_end = old.get(slot["date"], (None, None))
            _check_clock(slot["start_time"], "day_slots", start=True, current=old_start, minutes=minutes)
            if slot["end_time"] is not None:
                _check_clock(slot["end_time"], "day_slots", start=False, current=old_end, minutes=minutes)
        by_day = {slot["date"]: slot for slot in day_slots}
        if len(by_day) != len(day_slots) or set(by_day) != set(_each_day(start_date, end_date)):
            raise _invalid("day_slots_invalid", "Isi tepat satu jam per hari, dari tanggal mulai sampai tanggal selesai.", "day_slots")
        windows = [(d, by_day[d]["start_time"], by_day[d]["end_time"]) for d in sorted(by_day)]
    segments = []
    for day, first, last in windows:
        seg_start = datetime.combine(day, first.replace(second=0, microsecond=0), tzinfo=WIB)
        seg_end = _at(day, last) if last else None
        if seg_end is not None and seg_end <= seg_start:
            raise _bad_request("invalid_range", "Jam selesai harus setelah jam mulai pada setiap hari.", "day_slots")
        segments.append((to_db(seg_start), to_db(seg_end) if seg_end else None))  # hari tanpa jam selesai: None (PRD 18 T3)
    return segments[0][0], segments[-1][1], segments


MAX_SPAN_DAYS = 366


def _each_day(first, last):
    return [first + timedelta(days=i) for i in range((last - first).days + 1)]


def work_hours_view(day):
    """Satu-satunya sumber aturan jam Full day untuk FE (admin dan pegawai)."""
    check_date(day, "date")
    start, end = work_hours(day)
    return {"date": day, "start": start.strftime("%H:%M"), "end": end.strftime("%H:%M")}


def _check_not_past(start_at, now, schedule_type="per_jam"):
    # Berlaku sampai ke jam: mulai hari ini yang sudah lewat juga ditolak (ARD 32 M6).
    # Full day hari ini tetap boleh walau 07:30 sudah lewat: hanya tanggal sebelum hari ini yang ditolak.
    if schedule_type == "full_day":
        day, today = wib_date(from_db(start_at)), wib_date(now)
        if day < today:
            raise _bad_request("start_in_past", "Waktu mulai tidak boleh sudah lewat.", "start_date")
        # PRD 19 U11: Full Day hari ini ditutup setelah jam kerja habis (16:30, Jumat 17:00).
        if day == today and now.astimezone(WIB).time() >= work_hours(today)[1]:
            raise _bad_request("full_day_closed", "Jam kerja hari ini sudah habis, pesanan Full Day tidak bisa dibuat.",
                               "start_date")
        return
    if start_at < to_db(now):
        raise _bad_request("start_in_past", "Waktu mulai tidak boleh sudah lewat.", "start_date")


def _require_bookable_driver(conn, driver_id):
    """Urutan cek (ARD 14.2): ada, aktif, tidak Cuti, tertaut Telegram. Konfirmasi /oke butuh chat privat driver."""
    row = conn.execute(
        "SELECT d.is_active, d.is_on_leave, l.driver_id AS linked FROM driver d "
        "LEFT JOIN driver_telegram_link l ON l.driver_id = d.id WHERE d.id = ?",
        (driver_id,),
    ).fetchone()
    if row is None:
        raise AppError(404, "driver_not_found", "Driver tidak ditemukan.")
    if not row["is_active"]:
        raise _bad_request("driver_inactive", "Driver sudah dinonaktifkan dan tidak bisa dipesan.", "driver_id")
    if row["is_on_leave"]:
        raise _bad_request("driver_on_leave", "Driver sedang Cuti dan tidak bisa dipesan.", "driver_id")
    if row["linked"] is None:
        raise _bad_request("driver_not_linked", "Driver belum terhubung ke Telegram, jadi belum bisa dipesan.", "driver_id")


def _check_driver_start(conn, driver_id, start_at):
    row = conn.execute("SELECT earliest_start_time FROM driver WHERE id = ?", (driver_id,)).fetchone()
    if row and row["earliest_start_time"] and from_db(start_at).astimezone(WIB).strftime("%H:%M") < row["earliest_start_time"]:
        raise _bad_request("driver_start_too_early", "Jam mulai lebih awal dari jam tersedia driver.", "start_time")


def _week(day):
    return day - timedelta(days=day.weekday())


def _work_days(start_at, end_at, segments=None):
    """Hari kerja yang dipesan. Dengan segmen, hanya hari yang dipesan, termasuk hari tanpa jam selesai (PRD 18 T3)."""
    if segments:
        days = [wib_date(from_db(s)) for s, _ in segments]
    else:
        first = wib_date(from_db(start_at))
        last = wib_date(from_db(end_at) - timedelta(seconds=1)) if end_at else first
        days = _each_day(first, last)
    return {d for d in days if d.weekday() < 5}


def _reject_weekly_duplicate(conn, driver_id, division_id, category_id, start_at, end_at, exclude_id=None, segments=None,
                             pending_locks=True):
    """Kategori + driver sama boleh berulang di tanggal yang sama, ditolak di tanggal lain minggu itu (PRD 19 U7).

    `pending_locks=False` dipakai saat /oke: dari dua pesanan pending lama yang bertentangan, yang pertama diterima.
    """
    if category_id is None:
        return
    days = _work_days(start_at, end_at, segments)
    if not days:
        return
    statuses = "'pending', 'active', 'completed'" if pending_locks else "'active', 'completed'"
    rows = conn.execute(
        "SELECT id, start_at, end_at FROM booking WHERE driver_id = ? AND division_id = ? AND category_id = ? "
        f"AND status IN ({statuses}) AND deleted_at IS NULL AND id IS NOT ? ORDER BY start_at, id",
        (driver_id, division_id, category_id, exclude_id),
    ).fetchall()
    for row in rows:
        theirs = _work_days(row["start_at"], row["end_at"], segments_of(conn, row["id"]))
        clash = sorted(e for d in days for e in theirs if d != e and _week(d) == _week(e))
        if clash:
            # Untuk pop up FE: hanya nama driver, kategori, dan tanggal; tanpa pemesan atau tujuan.
            names = conn.execute("SELECT (SELECT name FROM driver WHERE id = ?), "
                                 "(SELECT name FROM destination_category WHERE id = ?)", (driver_id, category_id)).fetchone()
            raise AppError(
                409, "weekly_category_limit",
                "Driver sudah punya pesanan dengan kategori tujuan ini pada tanggal lain di minggu kerja yang sama.",
                [{"field": "category_id", "reason": "weekly_category_limit", "booking_id": row["id"],
                  "driver_name": names[0], "category_name": names[1], "date": clash[0].isoformat()}])


def current_times(conn, booking_id):
    """Jam pesanan sekarang (WIB) untuk melewatkan cek menit pada jam yang tidak diubah; {} bila tidak ada."""
    row = conn.execute("SELECT start_at, end_at FROM booking WHERE id = ?", (booking_id,)).fetchone() if booking_id else None
    if row is None:
        return {}
    start = from_db(row["start_at"]).astimezone(WIB)
    end = from_db(row["end_at"]).astimezone(WIB) if row["end_at"] else None
    slots = {}
    for seg_start, seg_end in segments_of(conn, booking_id) or []:
        a = from_db(seg_start).astimezone(WIB)
        slots[a.date()] = (a.time(), _end_parts(from_db(seg_end).astimezone(WIB))[1] if seg_end else None)
    return {"start_time": start.time(), "end_time": _end_parts(end)[1] if end else None, "day_slots": slots}


def segments_of(conn, booking_id):
    """Jam per hari pesanan lintas hari (PRD 17 S4), atau None untuk pesanan satu rentang (termasuk data lama)."""
    rows = conn.execute("SELECT start_at, end_at FROM booking_segment WHERE booking_id = ? ORDER BY start_at",
                        (booking_id,)).fetchall()
    return [(r[0], r[1]) for r in rows] or None


def _store_segments(conn, booking_id, segments):
    conn.execute("DELETE FROM booking_segment WHERE booking_id = ?", (booking_id,))
    if segments:
        conn.executemany("INSERT INTO booking_segment (booking_id, start_at, end_at) VALUES (?, ?, ?)",
                         [(booking_id, s, e) for s, e in segments])


def _span_end(start_at, end_at):
    """Jam selesai kosong (Sampai Selesai) berlaku sampai 24:00 WIB hari mulainya (PRD 19 U11)."""
    if end_at:
        return end_at
    day = wib_date(from_db(start_at)) + timedelta(days=1)
    return to_db(datetime.combine(day, time(0), tzinfo=WIB))


def last_end(row):
    """Akhir jadwal untuk pesanan yang belum dijawab: segmen terakhir, Sampai Selesai berarti 24:00 WIB."""
    segs = segments_list(row["segs"])
    return _span_end(*(segs[-1] if segs else (row["start_at"], row["end_at"])))


def overlapping(conn, driver_id, start_at, end_at, exclude_id=None, segments=None):
    """Pesanan lintas hari hanya bentrok pada jam hari yang sama (segmen), bukan pada seluruh rentang. Jam selesai
    kosong memblokir sampai 24:00 WIB, dua arah (PRD 19 U11)."""
    mine = [(s, _span_end(s, e)) for s, e in segments or [(start_at, end_at)]]
    rows = conn.execute(
        _SELECT + " WHERE b.driver_id = ? AND b.status IN ('active', 'pending') AND b.start_at < ? "
        "AND (b.end_at IS NULL OR b.end_at > ?) AND b.id IS NOT ? ORDER BY b.start_at, b.id",
        (driver_id, max(e for _, e in mine), min(s for s, _ in mine), exclude_id),
    ).fetchall()
    out = []
    for row in rows:
        theirs = [(s, _span_end(s, e)) for s, e in segments_of(conn, row["id"]) or [(row["start_at"], row["end_at"])]]
        if any(s < te and e > ts for s, e in mine for ts, te in theirs):
            out.append(row)
    return out


def _reject_overlap(conn, driver_id, start_at, end_at, exclude_id=None, segments=None):
    """Dipanggil di transaksi yang sama dengan penyimpanan, jadi dua permintaan serentak tidak lolos bersama."""
    rows = overlapping(conn, driver_id, start_at, end_at, exclude_id, segments)
    if rows:
        raise AppError(
            409, "booking_overlap", "Driver sudah punya pesanan pada waktu ini. Pilih jam lain atau driver lain.",
            [{"field": "start_time", "reason": "booking_overlap", "booking_id": row["id"]} for row in rows],
        )


def overlap_check(conn, now, driver_id, start_at, end_at, exclude_id=None):
    rows = overlapping(conn, driver_id, start_at, end_at, exclude_id)
    return {"count": len(rows), "bookings": [view(r, now) for r in rows]}


def _get(conn, booking_id):
    row = conn.execute(_SELECT + " WHERE b.id = ?", (booking_id,)).fetchone()
    if row is None:
        raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
    return row


def upcoming_for_driver(conn, driver_id, now):
    """Pesanan hari ini dan mendatang yang masih terbuka, terdekat dulu (bot /jadwal, PRD 19 U16)."""
    today = to_db(wib_day_range_utc(wib_date(now))[0])
    return conn.execute(
        _SELECT + " WHERE b.driver_id = ? AND b.status IN ('pending', 'active') AND b.deleted_at IS NULL "
        "AND " + EFFECTIVE_END + " > ? ORDER BY b.start_at, b.id", (driver_id, today)).fetchall()


def running_for_driver(conn, driver_id, now):
    """Pesanan Berjalan milik driver (FR-26, M2): active dan sudah mulai."""
    return conn.execute(
        _SELECT + " WHERE b.driver_id = ? AND b.status = 'active' AND b.start_at <= ? ORDER BY b.start_at, b.id",
        (driver_id, to_db(now)),
    ).fetchall()


def _get_visible(conn, booking_id):
    """Riwayat yang dihapus lunak (R9) dianggap tidak ada. `_get` tetap melihatnya untuk balasan bot atas pesan lama."""
    row = _get(conn, booking_id)
    if row["deleted_at"] is not None:
        raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
    return row


def get(conn, now, booking_id):
    return view(_get_visible(conn, booking_id), now)


def day_pieces(row, now):
    """Perjalanan dipotong per tanggal WIB (PRD 20 V5): daftar (mulai, selesai|None). Data di database tidak diubah.

    Selesai berhenti di completed_at; yang masih berjalan lewat jadwal atau tanpa jam selesai memanjang sampai sekarang.
    """
    def wib(value):
        return from_db(value).astimezone(WIB) if value else None

    if row["segs"]:
        return [(wib(s), wib(e)) for s, e in segments_list(row["segs"])]
    start, end = wib(row["start_at"]), wib(row["end_at"])
    if row["status"] == "completed":
        end = wib(row["completed_at"]) or end
    open_end = row["status"] == "active" and row["start_at"] <= to_db(now) and (end is None or end <= now)
    limit = now.astimezone(WIB) if open_end else end
    pieces = []
    while limit is not None:
        midnight = datetime.combine(start.date() + timedelta(days=1), time(0), tzinfo=WIB)
        if limit <= midnight:
            break
        pieces.append((start, midnight))
        start = midnight
    pieces.append((start, None if open_end else end))
    return pieces


# Kolom yang bisa diurutkan (PRD 20 V7). Kunci menerima (baris, mulai potongan).
SORT_KEYS = {
    "date": lambda row, start, now: start,
    "time": lambda row, start, now: start.time(),
    "driver": lambda row, start, now: row["driver_name"].casefold(),
    "requester": lambda row, start, now: row["requester_name"].casefold(),
    "division": lambda row, start, now: row["division_name"].casefold(),
    "category": lambda row, start, now: (row["category_name"] or "").casefold(),
    "destination": lambda row, start, now: row["destination"].casefold(),
    "notes": lambda row, start, now: (row["notes"] or "").casefold(),
    "status": lambda row, start, now: STATUS_LABELS[derive(row, now)[0]],
}


def list_page(conn, now, day_from, day_to, driver_id, statuses, page, page_size, newest_first=False,
              owner_employee_id=None, sort="date"):
    """Satu item per tanggal perjalanan; `id` tetap id pesanan. `total` menghitung item."""
    if day_to < day_from:
        raise _bad_request("invalid_range", "Tanggal akhir tidak boleh sebelum tanggal awal.", "to")
    if (day_to - day_from).days >= 366:
        raise _bad_request("range_too_long", "Rentang tanggal maksimal 366 hari.", "to")
    range_start, _ = wib_day_range_utc(day_from)
    _, range_end = wib_day_range_utc(day_to)
    where = ["b.deleted_at IS NULL", "b.start_at < :range_end", ACTUAL_END + " > :range_start"]
    params = {"now": to_db(now), "range_start": to_db(range_start), "range_end": to_db(range_end)}
    if driver_id is not None:
        where.append("b.driver_id = :driver_id")
        params["driver_id"] = driver_id
    if owner_employee_id is not None:
        where.append("b.requester_employee_id = :owner_employee_id")
        params["owner_employee_id"] = owner_employee_id
    if statuses:
        where.append("(" + " OR ".join(_STATUS_SQL[s] for s in statuses) + ")")
    # shortcut: potong dan urutkan di Python atas semua pesanan dalam rentang (maks 366 hari); pindah ke SQL bila lambat.
    rows = conn.execute(_SELECT + " WHERE " + " AND ".join(where), params).fetchall()
    pieces = [(row, start, end) for row in rows for start, end in day_pieces(row, now)
              if day_from <= start.date() <= day_to]
    pieces.sort(key=lambda p: (p[1], p[0]["id"]), reverse=newest_first)
    if sort != "date":
        pieces.sort(key=lambda p: SORT_KEYS[sort](p[0], p[1], now), reverse=newest_first)
    items = [
        {**view(row, now), "row_date": start.date().isoformat(), "row_start_at": start.isoformat(),
         "row_end_at": end.isoformat() if end else None}
        for row, start, end in pieces[(page - 1) * page_size:page * page_size]
    ]
    return {"items": items, "page": page, "page_size": page_size, "total": len(pieces)}


def reject_multi_day(segments):
    """PRD 19 U6: pesanan baru satu tanggal; lintas hari hanya data lama."""
    if segments:
        raise _invalid("multi_day_replaced", "Pesanan lebih dari satu hari dibuat per tanggal.", "end_date")


def open_pending(conn, now, driver_id=None):
    """Pesanan Menunggu Konfirmasi yang jadwalnya belum lewat, terdekat dulu."""
    rows = conn.execute(_SELECT + " WHERE b.status = 'pending' AND b.deleted_at IS NULL AND (? IS NULL OR b.driver_id = ?) "
                        "ORDER BY b.start_at, b.id", (driver_id, driver_id)).fetchall()
    return [r for r in rows if last_end(r) > to_db(now)]


def _prepare(now, data):
    start_at, end_at, segments = schedule(
        data["start_date"], data.get("start_time"), data.get("end_date"), data.get("end_time"), data["schedule_type"],
        data.get("day_slots"),
    )
    _check_not_past(start_at, now, data["schedule_type"])
    reject_multi_day(segments)
    return start_at, end_at, segments


def _insert(conn, actor, now, notifier, data, when, status, source):
    """Cek dan simpan satu pesanan. Pemanggil membuka transaksi."""
    start_at, end_at, segments = when
    _require_bookable_driver(conn, data["driver_id"])
    _check_driver_start(conn, data["driver_id"], start_at)
    divisions.require_active(conn, data["division_id"])
    destination_catalog.require_same_division(conn, "category", data.get("category_id"), data["division_id"])
    location_name = destination_catalog.require_same_division(conn, "location", data.get("location_id"), data["division_id"])
    if location_name:
        data = {**data, "destination": location_name}
    _reject_weekly_duplicate(conn, data["driver_id"], data["division_id"], data.get("category_id"), start_at, end_at,
                             segments=segments)
    _reject_overlap(conn, data["driver_id"], start_at, end_at, segments=segments)
    stamp = to_db(now)
    cur = conn.execute(
        "INSERT INTO booking (driver_id, requester_name, requester_employee_id, division_id, destination, category_id, location_id, notes, schedule_type, "
        "start_at, end_at, status, source, created_by_admin_id, created_at, updated_at) "
        "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        (
            data["driver_id"], data["requester_name"], data.get("requester_employee_id"), data["division_id"], data["destination"],
            data.get("category_id"), data.get("location_id"),
            data.get("notes"), data["schedule_type"], start_at, end_at, status, source, actor.admin_id, stamp,
            stamp,
        ),
    )
    booking_id = cur.lastrowid
    _store_segments(conn, booking_id, segments)
    row = _get(conn, booking_id)
    audit.write(
        conn, actor=actor, entity_type="booking", entity_id=booking_id, action="create", now=now,
        after=_snapshot(row),
    )
    telegram = notifier.enqueue(
        conn, kind="booking_confirm_request", booking_id=booking_id, driver_id=data["driver_id"], now=now
    )
    if source == "web":
        notifier.enqueue(conn, kind="booking_created", booking_id=booking_id, driver_id=data["driver_id"],
                         now=now, to_group=True)
    return booking_id, telegram


def create(conn, actor, now, notifier, data, *, status="pending", source="web"):
    """Pesanan baru selalu menunggu /oke driver di chat privat (ADR-010). Respons: pesanan, warnings (kosong), telegram."""
    when = _prepare(now, data)
    with transaction(conn):
        booking_id, telegram = _insert(conn, actor, now, notifier, data, when, status, source)
        row = _get(conn, booking_id)
    return {"booking": view(row, now), "warnings": [], "telegram": telegram}


def _item_error(index, exc):
    details = [{**d, "field": f"items.{index}.{d.get('field')}"} for d in exc.details] or [
        {"field": f"items.{index}", "reason": exc.code}]
    return AppError(exc.status, exc.code, exc.message, details, exc.headers)


def create_batch(conn, actor, now, notifier, common, items, *, source="web"):
    """PRD 19 U6: satu pesanan per tanggal, semua tersimpan atau tidak sama sekali. `field` galat: items.<n>.<nama>."""
    if len({item["date"] for item in items}) != len(items):
        raise _invalid("duplicate_date", "Tiap tanggal cukup diisi sekali.", "items")
    prepared = []
    for index, item in enumerate(items):
        day = item["date"]
        data = {**common, **item, "start_date": day, "end_date": day if item.get("end_time") else None}
        try:
            prepared.append((data, _prepare(now, data)))
        except AppError as exc:
            raise _item_error(index, exc) from None
    made = []
    with transaction(conn):
        for index, (data, when) in enumerate(prepared):
            try:
                made.append(_insert(conn, actor, now, notifier, data, when, "pending", source))
            except AppError as exc:
                batch_ids = {booking_id for booking_id, _ in made}
                for detail in exc.details:  # bentrok dengan isian lain: id-nya ikut dibatalkan, jangan dikirim
                    if detail.get("booking_id") in batch_ids:
                        del detail["booking_id"]
                raise _item_error(index, exc) from None
        rows = [(_get(conn, booking_id), telegram) for booking_id, telegram in made]
    return [{"booking": view(row, now), "warnings": [], "telegram": telegram} for row, telegram in rows]


def update(conn, actor, now, notifier, booking_id, changes, owner_employee_id=None):
    """Edit parsial. Tidak pernah mengubah status. Tanpa perubahan nilai: tanpa audit dan tanpa pesan.
    Booking Selesai dan Dibatalkan ditolak untuk semua field."""
    with transaction(conn):
        row = _get_visible(conn, booking_id)
        if owner_employee_id is not None and row["requester_employee_id"] != owner_employee_id:
            raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
        if row["status"] == "cancelled":
            raise AppError(409, "booking_cancelled", "Pesanan yang dibatalkan tidak bisa diubah.")
        if row["status"] == "completed":
            # Selesai tidak bisa diubah sama sekali (ARD 17, E1), bahkan tanpa perubahan nilai atau dengan body kosong.
            raise AppError(409, "booking_completed", "Pesanan yang sudah selesai tidak bisa diubah.")
        if row["requester_employee_id"] is not None and "requester_employee_id" not in changes:
            if "requester_name" in changes or "division_id" in changes:
                raise AppError(422, "employee_invalid", "Pilih pegawai pemesan untuk mengubah divisi atau nama.")
        before = _snapshot(row)
        after = dict(before)
        after.update({k: changes[k] for k in _EDITABLE if k in changes})
        if "requester_employee_id" in changes:
            after["requester_employee_id"] = changes["requester_employee_id"]
        schedule_keys = ("start_date", "start_time", "end_date", "end_time", "day_slots")
        segments_new = segments_of(conn, booking_id)
        cur_start = from_db(row["start_at"]).astimezone(WIB)
        cur_end = from_db(row["end_at"]).astimezone(WIB) if row["end_at"] else None
        if (any(k in changes for k in schedule_keys) or after["schedule_type"] != before["schedule_type"]) and \
                not _schedule_unchanged(changes, cur_start, cur_end, before["schedule_type"], after["schedule_type"]):
            full = after["schedule_type"] == "full_day"
            # Full day: jam tidak pernah berasal dari booking lama, hanya dari jam kerja. Jam dari klien ditolak schedule().
            start_date = changes.get("start_date", cur_start.date())
            cur_end_date, cur_end_time = _end_parts(cur_end)
            end_date = changes.get("end_date", cur_end_date)
            if end_date is not None and end_date != start_date:
                # Lintas hari: jam hanya dari yang dikirim (per hari atau jam kerja), tidak diwarisi dari booking lama.
                start_time, end_time = changes.get("start_time"), changes.get("end_time")
            else:
                start_time = changes.get("start_time", None if full else cur_start.time())
                end_time = changes.get("end_time", None if full else cur_end_time)
            after["start_at"], after["end_at"], segments_new = schedule(
                start_date, start_time, end_date, end_time, after["schedule_type"], changes.get("day_slots"),
                current=current_times(conn, booking_id), minutes=row["status"] not in ("completed", "cancelled"))
        old_segments = segments_of(conn, booking_id)
        seg_changed = segments_new != old_segments
        was_multi = old_segments or (cur_end and wib_date(cur_end - timedelta(seconds=1)) != cur_start.date())
        if seg_changed and segments_new and not was_multi:
            raise _invalid("multi_day_replaced", "Pesanan lebih dari satu hari dibuat per tanggal.", "end_date")
        telegram = None
        if after != before or seg_changed:
            if after["division_id"] != before["division_id"]:
                divisions.require_active(conn, after["division_id"])
            destination_catalog.require_same_division(conn, "category", after["category_id"], after["division_id"],
                                                      allow_inactive=after["category_id"] == before["category_id"])
            location_name = destination_catalog.require_same_division(conn, "location", after["location_id"], after["division_id"],
                                                                       allow_inactive=after["location_id"] == before["location_id"])
            if location_name and (after["location_id"] != before["location_id"] or after["division_id"] != before["division_id"]):
                after["destination"] = location_name
            elif location_name:
                after["destination"] = before["destination"]
            driver_changed = after["driver_id"] != before["driver_id"]
            if driver_changed and row["status"] == "active" and row["start_at"] <= to_db(now):
                raise AppError(409, "driver_change_running",
                               "Driver pesanan yang sedang berjalan tidak bisa diganti. Selesaikan atau batalkan pesanan ini, lalu buat pesanan baru.")
            # FR-43: ubah tanggal atau jam pesanan Terkonfirmasi (belum mulai) juga minta /oke ulang.
            rescheduled = row["status"] == "active" and row["start_at"] > to_db(now) and (
                seg_changed or any(after[k] != before[k] for k in ("start_at", "end_at")))
            if driver_changed:
                _require_bookable_driver(conn, after["driver_id"])
            if driver_changed or rescheduled:
                # Driver baru atau jadwal baru harus diterima sendiri (default Q3): booking kembali menunggu konfirmasi.
                after["status"], after["ack_at"] = "pending", None
            # Hanya bila pemanggil menggeser mulai; menghitung ulang jam Full day booking lama tidak dianggap pemindahan.
            if after["start_at"] != before["start_at"] and (
                    "start_date" in changes or "start_time" in changes or after["schedule_type"] != before["schedule_type"]):
                _check_not_past(after["start_at"], now, after["schedule_type"])
            moved = seg_changed or any(after[k] != before[k] for k in ("driver_id", "start_at", "end_at"))
            if driver_changed or after["start_at"] != before["start_at"]:
                _check_driver_start(conn, after["driver_id"], after["start_at"])
            # Ganti jam di tanggal yang sama tidak dicek, agar data lama yang sudah bertentangan masih bisa diubah.
            if any(after[k] != before[k] for k in ("driver_id", "division_id", "category_id")) or \
                    _work_days(after["start_at"], after["end_at"], segments_new) != \
                    _work_days(before["start_at"], before["end_at"], old_segments):
                _reject_weekly_duplicate(conn, after["driver_id"], after["division_id"], after["category_id"],
                                         after["start_at"], after["end_at"], booking_id, segments_new)
            # booking selesai tidak ikut dihitung bentrok, jadi memindahnya juga tidak dicek
            if moved and row["status"] in ("active", "pending"):
                _reject_overlap(conn, after["driver_id"], after["start_at"], after["end_at"], booking_id, segments_new)
            conn.execute(
                "UPDATE booking SET driver_id = ?, requester_name = ?, requester_employee_id = ?, division_id = ?, destination = ?, category_id = ?, location_id = ?, notes = ?, "
                "schedule_type = ?, start_at = ?, end_at = ?, status = ?, ack_at = ?, updated_at = ? WHERE id = ?",
                (
                    after["driver_id"], after["requester_name"], after["requester_employee_id"], after["division_id"], after["destination"],
                    after["category_id"], after["location_id"],
                    after["notes"], after["schedule_type"], after["start_at"], after["end_at"], after["status"],
                    after["ack_at"], to_db(now), booking_id,
                ),
            )
            if seg_changed:
                _store_segments(conn, booking_id, segments_new)
            audit.write(
                conn, actor=actor, entity_type="booking", entity_id=booking_id, action="update", now=now,
                before=before, after=after,
            )
            if driver_changed:
                notifier.enqueue(
                    conn, kind="booking_cancelled", booking_id=booking_id, driver_id=before["driver_id"], now=now,
                    before=before,
                )
                telegram = notifier.enqueue(
                    conn, kind="booking_confirm_request", booking_id=booking_id, driver_id=after["driver_id"], now=now
                )
            else:
                telegram = notifier.enqueue(
                    conn, kind="booking_updated", booking_id=booking_id, driver_id=after["driver_id"], now=now,
                    previous=before,
                )
            notifier.enqueue(conn, kind="booking_updated", booking_id=booking_id, driver_id=after["driver_id"], now=now,
                             previous=before, to_group=True)
        result = view(_get(conn, booking_id), now)
    return {"booking": result, "warnings": [], "telegram": telegram}


def cancel(conn, actor, now, notifier, booking_id, reason=None, owner_driver_id=None, owner_employee_id=None,
           tell_group=False, only_pending=False):
    """Admin membatalkan booking pending atau active. Driver (ADR-012) hanya yang pending atau Terjadwal miliknya,
    dengan alasan. Update bersyarat: pembatalan driver dan admin yang berbalapan, satu yang berhasil."""
    by_driver = actor.type == "driver"
    with transaction(conn):
        row = _get(conn, booking_id)
        if owner_employee_id is not None and row["requester_employee_id"] != owner_employee_id:
            raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
        if by_driver and row["driver_id"] != owner_driver_id:
            raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
        if row["status"] == "completed":
            raise AppError(409, "booking_completed", "Pesanan yang sudah selesai tidak bisa dibatalkan.")
        if only_pending and row["status"] != "pending":
            raise AppError(409, "booking_not_pending", "Pesanan ini sudah tidak menunggu konfirmasi.")
        stamp = to_db(now)
        if by_driver and row["status"] == "active" and row["start_at"] <= stamp:
            raise AppError(409, "booking_running", "Pesanan yang sedang berjalan tidak bisa dibatalkan driver.")
        guard = "(status = 'pending' OR (status = 'active' AND start_at > ?))" if by_driver else "status IN ('pending', 'active')"
        cur = conn.execute(
            "UPDATE booking SET status = 'cancelled', cancelled_at = ?, cancelled_by = ?, cancel_reason = ?, updated_at = ? "
            f"WHERE id = ? AND {guard}",
            (stamp, "driver" if by_driver else "admin", reason, stamp, booking_id)
            + ((stamp,) if by_driver else ()),
        )
        if cur.rowcount == 0:
            raise AppError(409, "booking_not_active", "Pesanan ini sudah dibatalkan.")
        after = _get(conn, booking_id)
        audit.write(
            conn, actor=actor, entity_type="booking", entity_id=booking_id, action="cancel", now=now,
            before=_snapshot(row), after=_snapshot(after),
        )
        notifier.enqueue(
            conn, kind="booking_cancelled_by_driver" if by_driver else "booking_cancelled", booking_id=booking_id,
            driver_id=row["driver_id"], now=now, copy_admins=not by_driver,
        )
        if tell_group:  # /cancel admin dari bot: grup diberi tahu seperti aksi driver (R1)
            notifier.enqueue(conn, kind="booking_cancelled", booking_id=booking_id, driver_id=row["driver_id"], now=now,
                             to_group=True)
    return view(after, now)


def complete(conn, actor, now, notifier, booking_id, owner_driver_id=None, owner_employee_id=None):
    """Hanya booking Berjalan yang bisa ditutup. Update bersyarat: dua penutup bersamaan, satu yang berhasil.

    Penutupan oleh admin mengirim pesan ke driver (M3). Penutupan oleh driver mengirim pesan ke grup.
    """
    with transaction(conn):
        row = _get(conn, booking_id)
        if owner_employee_id is not None and row["requester_employee_id"] != owner_employee_id:
            raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
        if owner_driver_id is not None and row["driver_id"] != owner_driver_id:
            raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
        if row["status"] == "active" and row["start_at"] > to_db(now):
            raise AppError(409, "booking_not_started", "Pesanan yang belum berjalan hanya bisa dibatalkan.")
        stamp = to_db(now)
        cur = conn.execute(
            "UPDATE booking SET status = 'completed', completed_at = ?, end_at = COALESCE(end_at, ?), updated_at = ? "
            "WHERE id = ? AND status = 'active' AND start_at <= ?",
            (stamp, stamp, stamp, booking_id, stamp),
        )
        if cur.rowcount == 0:
            raise AppError(409, "booking_not_active", "Hanya pesanan yang sedang berjalan yang bisa ditandai selesai.")
        after = _get(conn, booking_id)
        audit.write(
            conn, actor=actor, entity_type="booking", entity_id=booking_id, action="complete", now=now,
            before=_snapshot(row), after=_snapshot(after),
        )
        kind = "booking_completed_by_admin" if actor.type == "admin" else "booking_completed_by_driver"
        notifier.enqueue(conn, kind=kind, booking_id=booking_id, driver_id=row["driver_id"], now=now)
        if actor.type == "admin":
            notifier.enqueue(conn, kind=kind, booking_id=booking_id, driver_id=row["driver_id"], now=now,
                             to_group=True)
    return view(after, now)


def confirm(conn, actor, now, notifier, booking_id, owner_driver_id=None):
    """Driver menjawab /oke di chat privat: pending menjadi active. Update bersyarat, jadi `/oke` ganda hanya sekali berhasil."""
    with transaction(conn):
        row = _get(conn, booking_id)
        if owner_driver_id is not None and row["driver_id"] != owner_driver_id:
            raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
        if row["status"] == "pending":
            if last_end(row) <= to_db(now):  # FR-22: jadwal yang sudah lewat tidak bisa diterima
                raise AppError(409, "booking_schedule_passed", "Jadwal pesanan ini sudah lewat, jadi tidak bisa diterima.")
            segments = segments_of(conn, booking_id)
            _reject_weekly_duplicate(conn, row["driver_id"], row["division_id"], row["category_id"], row["start_at"],
                                     row["end_at"], booking_id, segments, pending_locks=False)
            _reject_overlap(conn, row["driver_id"], row["start_at"], row["end_at"], booking_id, segments)
        stamp = to_db(now)
        cur = conn.execute(
            "UPDATE booking SET status = 'active', ack_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'",
            (stamp, stamp, booking_id),
        )
        if cur.rowcount == 0:
            raise AppError(409, "booking_not_pending", "Pesanan ini tidak menunggu konfirmasi.")
        after = _get(conn, booking_id)
        audit.write(
            conn, actor=actor, entity_type="booking", entity_id=booking_id, action="confirm", now=now,
            before=_snapshot(row), after=_snapshot(after),
        )
        notifier.enqueue(conn, kind="booking_confirmed", booking_id=booking_id, driver_id=row["driver_id"], now=now)
        if actor.type == "admin":  # driver tidak menjawab sendiri, jadi ia perlu diberi tahu
            notifier.enqueue(conn, kind="booking_confirmed", booking_id=booking_id, driver_id=row["driver_id"], now=now,
                             to_group=False)
    return view(after, now)


# Riwayat yang diisi admin (PRD 16 R9; tidak bisa diubah, PRD 19 U13): tanpa Telegram, tanpa cek bentrok atau batas mingguan karena
# mencatat kejadian yang sudah lewat.
_HISTORY_STATUS = {"selesai": "completed", "dibatalkan": "cancelled"}


def _schedule_unchanged(changes, cur_start, cur_end, before_type, after_type):
    """PATCH tanpa day_slots yang tidak mengubah jadwal tidak divalidasi ulang dan segmennya tetap (PO 2026-12-07).
    Untuk lintas hari, jam tingkat atas yang null berarti tidak dikirim, bukan dihapus."""
    if after_type != before_type or "day_slots" in changes:
        return False
    end_date, end_time = _end_parts(cur_end)
    multi = end_date is not None and end_date != cur_start.date()
    current = {"start_date": cur_start.date(), "end_date": end_date,
               "start_time": cur_start.time(), "end_time": end_time}
    for key, value in changes.items():
        if key not in current:
            continue
        if multi and key.endswith("_time") and value is None:
            continue
        if value != current[key]:
            return False
    return True


def _require_ends(status, spans):
    """Riwayat Selesai harus punya jam selesai di setiap hari. Dibatalkan boleh kosong (PRD 18 T3)."""
    if status == "selesai" and any(e is None for _, e in spans):
        raise _invalid("required", "Jam selesai wajib diisi untuk riwayat Selesai.", "end_time")


def _history_span(data, now, day_slots=None):
    start_at, end_at, segments = schedule(data["start_date"], data.get("start_time"), data.get("end_date"),
                                          data.get("end_time"), data["schedule_type"], day_slots, minutes=False)
    _require_ends(data["status"], segments or [(start_at, end_at)])
    # Tanpa jam selesai berlaku sampai 24:00 hari mulai, jadi perjalanan hari ini atau esok belum berakhir (FR-42).
    if _span_end(*(segments[-1] if segments else (start_at, end_at))) > to_db(now):
        raise _bad_request("end_in_future", "Riwayat hanya untuk perjalanan yang sudah berakhir.", "end_date")
    return start_at, end_at, segments


def _history_refs(conn, values, before=None):
    if conn.execute("SELECT 1 FROM driver WHERE id = ?", (values["driver_id"],)).fetchone() is None:
        raise AppError(404, "driver_not_found", "Driver tidak ditemukan.")
    if before is None or values["division_id"] != before["division_id"]:
        divisions.require_active(conn, values["division_id"])
    destination_catalog.require_same_division(conn, "category", values["category_id"], values["division_id"],
                                              allow_inactive=True)
    location = destination_catalog.require_same_division(conn, "location", values["location_id"], values["division_id"],
                                                         allow_inactive=True)
    if location and (before is None or values["location_id"] != before["location_id"]):
        values["destination"] = location


def _closed(values, status, end_at):
    values["status"] = _HISTORY_STATUS[status]
    done = values["status"] == "completed"
    values["completed_at"] = end_at if done else None
    values["cancelled_at"] = None if done else values["start_at"]
    values["cancelled_by"] = None if done else "admin"
    if done:
        values["cancel_reason"] = None


def history_create(conn, actor, now, data):
    start_at, end_at, segments = _history_span(data, now, data.get("day_slots"))
    values = {k: data.get(k) for k in _EDITABLE + ("requester_employee_id", "cancel_reason")}
    values.update(start_at=start_at, end_at=end_at, source="web", ack_at=None)
    with transaction(conn):
        _history_refs(conn, values)
        _closed(values, data["status"], end_at)
        stamp = to_db(now)
        columns = [*_AUDIT_FIELDS, "created_by_admin_id", "created_at", "updated_at"]
        cur = conn.execute(
            f"INSERT INTO booking ({', '.join(columns)}) VALUES ({', '.join('?' * len(columns))})",
            [*(values[k] for k in _AUDIT_FIELDS), actor.admin_id, stamp, stamp])
        _store_segments(conn, cur.lastrowid, segments)
        row = _get(conn, cur.lastrowid)
        audit.write(conn, actor=actor, entity_type="booking", entity_id=row["id"], action="create", now=now,
                    after=_snapshot(row))
    return view(row, now)


def _get_history(conn, booking_id):
    row = _get_visible(conn, booking_id)
    if row["status"] not in _HISTORY_STATUS.values():
        raise AppError(409, "booking_not_history", "Hanya perjalanan Selesai atau Dibatalkan yang bisa diubah di riwayat.")
    return row


def history_delete(conn, actor, now, booking_id):
    with transaction(conn):
        before = _snapshot(_get_history(conn, booking_id))
        stamp = to_db(now)
        conn.execute("UPDATE booking SET deleted_at = ?, updated_at = ? WHERE id = ?", (stamp, stamp, booking_id))
        audit.write(conn, actor=actor, entity_type="booking", entity_id=booking_id, action="delete", now=now,
                    before={**before, "deleted_at": None}, after={**before, "deleted_at": stamp})
