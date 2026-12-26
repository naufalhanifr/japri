"""Ekspor Excel bulanan riwayat perjalanan (PRD 16 R3)."""

from datetime import date, timedelta
from io import BytesIO

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

from . import bookings
from .errors import AppError
from .timeutil import WIB, from_db, to_db, wib_day_range_utc

HEADERS = ("Driver", "Tanggal mulai", "Tanggal selesai", "Jam mulai", "Jam selesai aktual", "Pemesan", "Divisi",
           "Kategori", "Tujuan", "Catatan", "Status")


def month_workbook(conn, now, first_day, driver_id=None):
    """Booking lintas bulan masuk di tiap bulan yang disentuh, satu baris per hari (PRD 17 S4). Pending dan yang dihapus tidak ikut."""
    next_month = date(first_day.year + first_day.month // 12, first_day.month % 12 + 1, 1)
    last_day = next_month - timedelta(days=1)
    params = {"now": to_db(now), "start": to_db(wib_day_range_utc(first_day)[0]),
              "end": to_db(wib_day_range_utc(next_month - timedelta(days=1))[1]), "driver_id": driver_id}
    rows = conn.execute(
        bookings._SELECT + " WHERE b.deleted_at IS NULL AND b.status != 'pending' AND b.start_at < :end AND "
        + bookings.ACTUAL_END + " > :start AND (:driver_id IS NULL OR b.driver_id = :driver_id) "
        "ORDER BY d.name, b.start_at, b.id", params).fetchall()

    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Riwayat"
    sheet.append(HEADERS)
    for row in rows:
        done = from_db(row["completed_at"]).astimezone(WIB) if row["completed_at"] else None
        status = bookings.STATUS_LABELS[bookings.derive(row, now)[0]]
        for start, end, actual in _day_rows(row, now, done, first_day, last_day):
            sheet.append([_text(row["driver_name"]), start.date(), _end_date(start, end), start.time(),
                          _end_clock(start, actual), _text(row["requester_name"]), _text(row["division_name"]),
                          _text(row["category_name"]), _text(row["destination"]), _text(row["notes"]), status])
            _format_row(sheet)
    if sheet.max_row == 1:
        raise AppError(404, "export_empty", "Belum ada pesanan di bulan ini.")
    for index, width in enumerate((20, 14, 15, 11, 18, 20, 16, 18, 30, 30, 12)):
        sheet.column_dimensions[chr(ord("A") + index)].width = width
    output = BytesIO()
    workbook.save(output)
    return output.getvalue()


def _day_rows(row, now, done, first_day, last_day):
    """(mulai, selesai, selesai aktual) per tanggal dalam bulan ini (PRD 20 V5). Selesai aktual hanya untuk pesanan
    selesai; pada jam per hari, hari terakhir memakai waktu selesai dan hari lain jam hari itu."""
    pieces = bookings.day_pieces(row, now)
    out = []
    for index, (start, end) in enumerate(pieces):
        if not first_day <= start.date() <= last_day:
            continue
        actual = None
        if done:
            actual = done if row["segs"] and index == len(pieces) - 1 else end
        out.append((start, end, actual))
    return out


def _is_midnight(start, end):
    return end.date() == start.date() + timedelta(days=1) and (end.hour, end.minute) == (0, 0)


def _end_date(start, end):
    if end is None:
        return None
    return start.date() if _is_midnight(start, end) else end.date()


def _end_clock(start, actual):
    if actual is None:
        return None
    return "24:00" if _is_midnight(start, actual) else actual.time()


def _format_row(sheet):
    for cell in sheet[sheet.max_row]:
        if isinstance(cell.value, str):
            cell.data_type = "s"  # teks pengguna berawalan "=" tidak boleh jadi rumus
            cell.quotePrefix = True
        elif cell.column in (2, 3) and cell.value:
            cell.number_format = "yyyy-mm-dd"
        elif cell.column in (4, 5) and cell.value:
            cell.number_format = "hh:mm"


def _text(value):
    return ILLEGAL_CHARACTERS_RE.sub("", value) if value else value
