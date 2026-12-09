"""Data publik (SA 5.4, D11). Semua field dipilih eksplisit di sini: tidak ada `SELECT *` dan tidak ada
pemakaian ulang view admin, jadi kolom baru (mis. phone) tidak bisa ikut keluar tanpa disengaja."""

import threading
from datetime import timedelta

from . import bookings
from .bookings import check_date
from .errors import AppError
from .timeutil import from_db, to_db, to_wib_iso, wib_date, wib_day_range_utc

RECENT_HISTORY_SIZE = 5

_FROM = " FROM booking b JOIN driver d ON d.id = b.driver_id JOIN division dv ON dv.id = b.division_id"
_SELECT = (
    "SELECT b.id, b.driver_id, b.requester_name, b.destination, b.notes, b.schedule_type, b.start_at, b.end_at, "
    "b.status, b.completed_at, dv.name AS division_name, d.name AS driver_name, d.vehicle_type, d.vehicle_plate, "
    + bookings.SEGS + _FROM
)
_SHOWN = "b.deleted_at IS NULL AND b.status IN ('active', 'completed')"
# Timeline dan jadwal memakai akhir sebenarnya (PRD 16 R6); butuh :now.
_ACTUAL_OVERLAP = "b.start_at < :range_end AND " + bookings.ACTUAL_END + " > :range_start"
# Riwayat memuat semua status kecuali pending. terjadwal dan berjalan dibelah dari active, sama dengan bookings.derive.
_HISTORY_ALL = "b.status IN ('active', 'completed', 'cancelled')"
_NOT_DELETED = "b.deleted_at IS NULL"
_HISTORY_STATUS = {
    "terjadwal": "b.status = 'active' AND b.start_at > :now",
    "berjalan": "b.status = 'active' AND b.start_at <= :now",
    "selesai": "b.status = 'completed'",
    "dibatalkan": "b.status = 'cancelled'",
}


def _bad(code, message, field=None):
    return AppError(422, code, message, [{"field": field, "reason": code}] if field else [])


def resolve_range(now, date_, from_, to):
    """Satu tanggal, pasangan from dan to, atau hari ini WIB bila semuanya kosong."""
    if date_ is not None and (from_ is not None or to is not None):
        raise _bad("validation_error", "Pakai date atau from dan to, bukan keduanya.", "date")
    if date_ is not None:
        check_date(date_, "date")
        return date_, date_
    if from_ is None and to is None:
        today = wib_date(now)
        return today, today
    if from_ is None or to is None:
        raise _bad("validation_error", "Isi from dan to sekaligus.", "from" if from_ is None else "to")
    check_date(from_, "from")
    check_date(to, "to")
    return from_, to


def check_range(day_from, day_to, max_days):
    if day_to < day_from:
        raise _bad("invalid_range", "Tanggal akhir tidak boleh sebelum tanggal awal.", "to")
    if (day_to - day_from).days + 1 > max_days:
        raise _bad("range_too_long", f"Rentang tanggal maksimal {max_days} hari.", "to")


def check_page(settings, page_size):
    if page_size > settings.public_max_page_size:
        raise _bad("page_size_too_large", f"page_size maksimal {settings.public_max_page_size}.", "page_size")


def _bounds(day_from, day_to):
    return {
        "range_start": to_db(wib_day_range_utc(day_from)[0]),
        "range_end": to_db(wib_day_range_utc(day_to)[1]),
    }


def _driver(row):
    return {
        "id": row["driver_id"],
        "name": row["driver_name"],
        "vehicle_type": row["vehicle_type"],
        "vehicle_plate": row["vehicle_plate"],
    }


def _booking(row, now):
    status, overdue = bookings.derive(row, now)
    return {
        "id": row["id"],
        "driver": _driver(row),
        "requester_name": row["requester_name"],
        "division": row["division_name"],
        "destination": row["destination"],
        "notes": row["notes"],
        "schedule_type": row["schedule_type"],
        "start_at": to_wib_iso(row["start_at"]),
        "end_at": to_wib_iso(row["end_at"]) if row["end_at"] else None,
        "completed_at": to_wib_iso(row["completed_at"]) if row["completed_at"] else None,
        "status": status,
        "overdue": overdue,
        # Jam per hari (PRD 17 S4). Kosong: pakai rentang start_at sampai end_at seperti sebelumnya.
        "segments": [{"start_at": to_wib_iso(s), "end_at": to_wib_iso(e) if e else None}
                     for s, e in bookings.segments_list(row["segs"])],
    }


def _occupied(row, stamp):
    """Driver terpakai pada saat ini: di dalam salah satu segmen, atau sejak mulai untuk satu rentang."""
    segs = bookings.segments_list(row["segs"])
    if not segs:
        return row["start_at"] <= stamp
    return any(s <= stamp and (e is None or stamp < e) for s, e in segs)  # hari tanpa jam selesai: terpakai sejak mulai


def _next_start(row, stamp):
    segs = bookings.segments_list(row["segs"])
    if not segs:
        return row["start_at"] if row["start_at"] > stamp else None
    later = [s for s, _ in segs if s > stamp]
    return min(later) if later else None


def _current_end(row, stamp):
    segs = bookings.segments_list(row["segs"])
    if not segs:
        return row["end_at"]
    return next((e for s, e in segs if s <= stamp and (e is None or stamp < e)), None)


def _require_driver(conn, driver_id, active_only=False):
    row = conn.execute(
        "SELECT id, name, vehicle_type, vehicle_plate, is_active FROM driver WHERE id = ?", (driver_id,)
    ).fetchone()
    if row is None or (active_only and not row["is_active"]):
        raise AppError(404, "not_found", "Driver tidak ditemukan.")
    return row


class TTLCache:
    """Cache dashboard di memori. Satu kunci dihitung satu kali per masa berlaku, juga saat banyak pengunjung serentak."""

    def __init__(self, ttl_seconds, max_entries=64):
        self._ttl = timedelta(seconds=ttl_seconds)
        self._enabled = ttl_seconds > 0
        self._max = max_entries
        self._items = {}
        self._lock = threading.Lock()

    def get_or_compute(self, key, now, compute):
        if not self._enabled:
            return compute()
        with self._lock:
            hit = self._items.get(key)
            if hit is not None and now < hit[0]:
                return hit[1]
            value = compute()
            if len(self._items) >= self._max:
                self._items = {k: v for k, v in self._items.items() if now < v[0]}
                if len(self._items) >= self._max:
                    self._items.pop(next(iter(self._items)))
            self._items[key] = (now + self._ttl, value)
            return value


def dashboard(conn, now, day_from, day_to):
    stamp = to_db(now)
    live = day_from <= wib_date(now) <= day_to
    today_only = day_from == day_to == wib_date(now)
    drivers = conn.execute(
        "SELECT id, name, vehicle_type, vehicle_plate, is_on_leave FROM driver WHERE is_active = 1 ORDER BY name, id"
    ).fetchall()
    open_rows = conn.execute(
        _SELECT + " WHERE b.status = 'active' AND d.is_active = 1 ORDER BY b.start_at, b.id"
    ).fetchall()
    shown_rows = conn.execute(
        _SELECT + f" WHERE {_SHOWN} AND d.is_active = 1 AND {_ACTUAL_OVERLAP} ORDER BY b.start_at, b.id",
        {**_bounds(day_from, day_to), "now": stamp},
    ).fetchall()
    # PRD 20 V1: yang menunggu konfirmasi ikut di Jadwal Hari Ini, tidak di hitungan dan status kartu.
    bounds = _bounds(day_from, day_to)
    pending_rows = [
        r for r in conn.execute(
            _SELECT + " WHERE b.status = 'pending' AND b.deleted_at IS NULL AND d.is_active = 1 AND b.start_at < ? "
            "ORDER BY b.start_at, b.id", (bounds["range_end"],))
        if bookings.last_end(r) > bounds["range_start"]
    ]
    timeline_rows = sorted(shown_rows + pending_rows, key=lambda r: (r["start_at"], r["id"]))
    recent_rows = conn.execute(
        _SELECT + " WHERE b.status = 'completed' AND b.deleted_at IS NULL ORDER BY b.start_at DESC, b.id DESC LIMIT ?", (RECENT_HISTORY_SIZE,)
    ).fetchall()
    # Perjalanan hari ini (ARD 17, E2): Terjadwal, Sedang Jalan, dan Selesai yang mulai pada hari WIB ini, terbaru di
    # atas. Booking lintas hari lama dihitung pada hari mulainya. Selesai tetap ada sampai hari berganti. Booking
    # Sedang Jalan yang mulai sebelum hari ini (tanpa jam selesai atau lewat tengah malam) tetap ikut, supaya kartu
    # Sedang Jalan tidak punya Detail kosong.
    trip_rows = []
    if live:
        today_start, today_end = wib_day_range_utc(wib_date(now))
        trip_rows = conn.execute(
            _SELECT + f" WHERE {_SHOWN} AND d.is_active = 1 AND ((b.start_at >= :start AND b.start_at < :end) "
            "OR (b.status = 'active' AND b.start_at < :start)) ORDER BY b.start_at DESC, b.id DESC",
            {"start": to_db(today_start), "end": to_db(today_end)},
        ).fetchall()

    open_by_driver, shown_by_driver, trips_by_driver = {}, {}, {}
    for r in trip_rows:
        trips_by_driver.setdefault(r["driver_id"], []).append(r)
    for r in open_rows:
        open_by_driver.setdefault(r["driver_id"], []).append(r)
    for r in timeline_rows:
        shown_by_driver.setdefault(r["driver_id"], []).append(r)

    cards, counts = [], {"sedang_jalan": 0, "standby": 0, "cuti": 0}
    for d in drivers:
        mine = open_by_driver.get(d["id"], [])
        card = {
            "driver": {k: d[k] for k in ("id", "name", "vehicle_type", "vehicle_plate")},
            "state": None,
            "open_bookings_count": len(mine),
            "current": None,
            "running_count": None,
            "next": None,
            "trips": None,
            "trip_total": None,
        }
        if live:
            trips = trips_by_driver.get(d["id"], [])
            today = wib_date(now)
            waiting = [r for r in pending_rows if r["driver_id"] == d["id"] and wib_date(from_db(r["start_at"])) == today]
            card["trips"] = [_booking(r, now) for r in sorted(
                trips + waiting, key=lambda r: (r["start_at"], r["id"]), reverse=True)]
            card["trip_total"] = len(trips)
            started = [r for r in mine if _occupied(r, stamp)]
            upcoming = sorted((r for r in mine if _next_start(r, stamp)), key=lambda r: (_next_start(r, stamp), r["id"]))
            card["state"] = "cuti" if d["is_on_leave"] else ("sedang_jalan" if started else "standby")
            counts[card["state"]] += 1
            card["running_count"] = len(started)
            if started:
                card["current"] = _booking(min(started, key=lambda r: (
                    _current_end(r, stamp) is None, _current_end(r, stamp) or "", r["id"])), now)
            if upcoming:
                card["next"] = _booking(upcoming[0], now)
        cards.append(card)

    return {
        "generated_at": to_wib_iso(now),
        "range": {"start_date": day_from.isoformat(), "end_date": day_to.isoformat(), "includes_today": live},
        "summary": {
            "running": counts["sedang_jalan"] if live else None,
            "standby": counts["standby"] if live else None,
            "on_leave": counts["cuti"] if live else None,
            # Hari ini saja: sama dengan jumlah perjalanan di semua kartu. Rentang lain: booking yang beririsan.
            "total_trips": len(trip_rows) if today_only else len(shown_rows),
        },
        "drivers": cards,
        "timeline": {
            "start_date": day_from.isoformat(),
            "end_date": day_to.isoformat(),
            "items": [
                {"driver_id": d["id"], "bookings": [_booking(r, now) for r in shown_by_driver.get(d["id"], [])]}
                for d in drivers
            ],
        },
        "recent_history": [_booking(r, now) for r in recent_rows],
    }


def _page(conn, now, where, params, order, page, page_size):
    where_sql = " WHERE " + " AND ".join(where) if where else ""
    total = conn.execute("SELECT COUNT(*)" + _FROM + where_sql, params).fetchone()[0]
    rows = conn.execute(
        _SELECT + where_sql + order + " LIMIT :limit OFFSET :offset",
        {**params, "limit": page_size, "offset": (page - 1) * page_size},
    ).fetchall()
    return {"items": [_booking(r, now) for r in rows], "page": page, "page_size": page_size, "total": total}


def schedule(conn, now, day_from, day_to, driver_id, page, page_size):
    where, params = [_SHOWN, _ACTUAL_OVERLAP], {**_bounds(day_from, day_to), "now": to_db(now)}
    if driver_id is not None:
        _require_driver(conn, driver_id)
        where.append("b.driver_id = :driver_id")
        params["driver_id"] = driver_id
    return _page(conn, now, where, params, " ORDER BY b.start_at, b.id", page, page_size)


def open_bookings(conn, now, driver_id):
    driver = _require_driver(conn, driver_id, active_only=True)
    rows = conn.execute(
        _SELECT + " WHERE b.driver_id = ? AND b.status = 'active' ORDER BY b.start_at, b.id", (driver_id,)
    ).fetchall()
    return {
        "driver": {k: driver[k] for k in ("id", "name", "vehicle_type", "vehicle_plate")},
        "bookings": [_booking(r, now) for r in rows],
    }


def history(conn, now, day_from, day_to, driver_id, status, page, page_size):
    where = [_NOT_DELETED, _HISTORY_ALL if status is None else _HISTORY_STATUS[status]]
    params = {"now": to_db(now)} if status in ("terjadwal", "berjalan") else {}
    if driver_id is not None:
        _require_driver(conn, driver_id)
        where.append("b.driver_id = :driver_id")
        params["driver_id"] = driver_id
    if day_from is not None:
        where.append(bookings.EFFECTIVE_END + " > :range_start")
        params["range_start"] = to_db(wib_day_range_utc(day_from)[0])
    if day_to is not None:
        where.append("b.start_at < :range_end")
        params["range_end"] = to_db(wib_day_range_utc(day_to)[1])
    return _page(conn, now, where, params, " ORDER BY b.start_at DESC, b.id DESC", page, page_size)


def driver_options(conn):
    rows = conn.execute(
        "SELECT id, name, vehicle_type, vehicle_plate, is_active FROM driver ORDER BY name, id"
    ).fetchall()
    return {
        "items": [
            {
                "id": r["id"], "name": r["name"], "vehicle_type": r["vehicle_type"],
                "vehicle_plate": r["vehicle_plate"], "is_active": bool(r["is_active"]),
            }
            for r in rows
        ]
    }
