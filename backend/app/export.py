"""Ekspor Excel bulanan riwayat perjalanan (PRD 16 R3)."""

from datetime import date, timedelta
from io import BytesIO

from openpyxl import Workbook
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE

from . import bookings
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
        for start, end, actual in _day_rows(row, done, first_day, last_day):
            sheet.append([_text(row["driver_name"]), start.date(), end.date() if end else None, start.time(),
                          actual.time() if actual else None, _text(row["requester_name"]), _text(row["division_name"]),
                          _text(row["category_name"]), _text(row["destination"]), _text(row["notes"]), status])
            _format_row(sheet)
    for index, width in enumerate((20, 14, 15, 11, 18, 20, 16, 18, 30, 30, 12)):
        sheet.column_dimensions[chr(ord("A") + index)].width = width
    output = BytesIO()
    workbook.save(output)
    return output.getvalue()


def _day_rows(row, done, first_day, last_day):
    """(mulai, selesai, selesai aktual) per baris. Satu rentang lama tetap satu baris; jam per hari satu baris per hari
    dalam bulan ini. Selesai aktual hanya untuk pesanan selesai: hari terakhir memakai waktu selesai, hari lain jam hari itu."""
    segs = bookings.segments_list(row["segs"])
    if not segs:
        start = from_db(row["start_at"]).astimezone(WIB)
        end = done or (from_db(row["end_at"]).astimezone(WIB) if row["end_at"] else None)
        return [(start, end, done)]
    out = []
    for index, (s, e) in enumerate(segs):
        start = from_db(s).astimezone(WIB)
        if not first_day <= start.date() <= last_day:
            continue
        end = from_db(e).astimezone(WIB) if e else None
        actual = (done if index == len(segs) - 1 else end) if done else None
        out.append((start, end, actual))
    return out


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
