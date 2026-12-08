"""PRD 18 T3: jam selesai boleh kosong per hari pada pesanan lintas hari, dan butir SE gelombang 2 yang belum
diverifikasi (bentrok dan batas mingguan jam per hari, nomor driver tidak ikut ekspor)."""

import pytest

from io import BytesIO

from openpyxl import load_workbook

from conftest import booking_body, hdr
from test_admin_bot import setup  # noqa: F401


pytestmark = pytest.mark.usefixtures("legacy_multi_day")


def day(date, start, end=None):
    return {"date": date, "start_time": start, "end_time": end}


def multi(setup, slots, **extra):
    client, csrf = setup[0]
    driver, division = setup[1], setup[2]
    body = booking_body(driver["id"], division, start_date=slots[0]["date"], end_date=slots[-1]["date"],
                        start_time=None, end_time=None, day_slots=slots, **extra)
    return client.post("/api/admin/bookings", headers=hdr(csrf), json=body)


def single(setup, date, start, end):
    client, csrf = setup[0]
    driver, division = setup[1], setup[2]
    return client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(
        driver["id"], division, start_date=date, end_date=date, start_time=start, end_time=end))


@pytest.mark.usefixtures("no_weekly_limit")
def test_hari_tanpa_jam_selesai_memblokir_sampai_24_jam_itu_saja(setup, conn):
    # PRD 19 U11: Sampai Selesai memblokir dari jam mulai sampai 24:00 WIB hari itu; hari lain tidak terpengaruh.
    made = multi(setup, [day("2026-12-14", "08:00", "10:00"), day("2026-12-15", "08:00"),
                         day("2026-12-16", "08:00", "10:00")])
    assert made.status_code == 201, made.text
    assert made.json()["booking"]["day_slots"][1]["end"] is None
    clash = single(setup, "2026-12-15", "14:00", "16:00")  # di hari tanpa jam selesai: tetap bentrok
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "booking_overlap"
    assert single(setup, "2026-12-15", "07:00", "08:00").status_code == 201  # berakhir tepat saat mulai: tidak bentrok
    clash = single(setup, "2026-12-16", "09:00", "11:00")  # hari berikutnya memang bentrok
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "booking_overlap"


@pytest.mark.usefixtures("no_weekly_limit")
def test_pesanan_dengan_hari_terakhir_tanpa_jam_selesai_bentrok_di_hari_lain_juga(setup):
    made = multi(setup, [day("2026-12-14", "08:00", "10:00"), day("2026-12-15", "08:00")])
    assert made.status_code == 201, made.text
    assert made.json()["booking"]["end_at"] is None
    clash = single(setup, "2026-12-15", "09:00", "11:00")
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "booking_overlap"
    clash = single(setup, "2026-12-14", "09:00", "11:00")
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "booking_overlap"


def test_batas_mingguan_jam_per_hari_menghitung_hari_tanpa_jam_selesai(setup, conn):
    client, csrf = setup[0]
    first = multi(setup, [day("2026-12-14", "10:00", "12:00"), day("2026-12-15", "10:00", "12:00"),
                          day("2026-12-16", "10:00")], category_id=setup[2].category_id)
    assert first.status_code == 201, first.text
    conn.execute("UPDATE booking SET status = 'active' WHERE id = ?", (first.json()["booking"]["id"],))  # batas hanya untuk aktif/selesai
    again = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(
        setup[1]["id"], setup[2], start_date="2026-12-16", end_date="2026-12-16", start_time="14:00", end_time="15:00"))
    assert again.status_code == 409 and again.json()["error"]["code"] == "weekly_category_limit"
    next_week = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(
        setup[1]["id"], setup[2], start_date="2026-12-21", end_date="2026-12-21", start_time="14:00", end_time="15:00"))
    assert next_week.status_code == 201, next_week.text


def test_riwayat_dibatalkan_boleh_hari_tanpa_jam_selesai_tetapi_selesai_tidak(setup):
    client, csrf = setup[0]
    driver, division = setup[1], setup[2]
    cancelled = client.post("/api/admin/history", headers=hdr(csrf), json=booking_body(
        driver["id"], division, start_date="2026-10-31", end_date="2026-11-02", start_time=None, end_time=None,
        day_slots=[day("2026-10-31", "08:00", "10:00"), day("2026-11-01", "08:00"), day("2026-11-02", "08:00", "10:00")],
        status="dibatalkan"))
    assert cancelled.status_code == 201, cancelled.text
    done = client.post("/api/admin/history", headers=hdr(csrf), json=booking_body(
        driver["id"], division, start_date="2026-10-31", end_date="2026-11-02", start_time=None, end_time=None,
        day_slots=[day("2026-10-31", "08:00", "10:00"), day("2026-11-01", "08:00"), day("2026-11-02", "08:00", "10:00")],
        status="selesai"))
    assert done.status_code == 422 and done.json()["error"]["details"][0]["reason"] == "required"


def test_ekspor_tidak_memuat_nomor_driver(setup):
    client, csrf = setup[0]
    driver, division = setup[1], setup[2]
    made = client.post("/api/admin/history", headers=hdr(csrf), json=booking_body(
        driver["id"], division, start_date="2026-10-31", end_date="2026-11-01", start_time=None, end_time=None,
        day_slots=[day("2026-10-31", "08:00", "10:00"), day("2026-11-01", "08:00", "10:00")], status="selesai"))
    assert made.status_code == 201, made.text
    sheet = load_workbook(BytesIO(client.get("/api/admin/history/export", params={"month": "2026-10"}).content)).active
    cells = [str(value) for row in sheet.iter_rows(values_only=True) for value in row if value is not None]
    assert sheet.max_row == 2 and "Budi Santoso" in cells
    assert not any("0812" in cell or "3456" in cell or "7890" in cell for cell in cells)
