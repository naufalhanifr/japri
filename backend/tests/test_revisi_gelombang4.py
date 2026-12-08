"""PRD 19 (gelombang 4, JAPRI-169)."""

from datetime import datetime, timezone

import pytest

from app import bookings, messages
from app.errors import AppError
from conftest import booking_body, hdr, message_update, post_update
from test_admin_bot import setup  # noqa: F401


def post(setup, **kw):
    client, csrf = setup[0]
    return client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(setup[1]["id"], setup[2], **kw))


def batch(setup, *items):
    (client, csrf), driver, division = setup
    return client.post("/api/admin/bookings/batch", headers=hdr(csrf), json={
        "requester_employee_id": division.employee_id,
        "items": [{"driver_id": driver["id"], "destination": "Halim", "category_id": division.category_id,
                   "schedule_type": "per_jam", "start_time": "09:00", "end_time": "10:00", **item} for item in items]})


def code(response):
    return response.status_code, response.json()["error"]["code"]


def count(conn):
    return conn.execute("SELECT COUNT(*) FROM booking").fetchone()[0]


@pytest.mark.parametrize("day,utc_hour,utc_minute,closed", [
    (23, 9, 29, False), (23, 9, 30, True),  # Senin: tutup 16:30 WIB
    (27, 9, 59, False), (27, 10, 0, True),  # Jumat: tutup 17:00 WIB
])
def test_full_day_hari_ini_ditutup_setelah_jam_kerja(day, utc_hour, utc_minute, closed):
    now = datetime(2026, 11, day, utc_hour, utc_minute, tzinfo=timezone.utc)
    start_at = f"2026-11-{day}T00:30:00Z"  # 07:30 WIB
    if closed:
        with pytest.raises(AppError) as exc:
            bookings._check_not_past(start_at, now, "full_day")
        assert exc.value.code == "full_day_closed"
    else:
        bookings._check_not_past(start_at, now, "full_day")


def test_batch_satu_pesanan_per_tanggal_dan_atomik(setup, conn):
    made = batch(setup, {"date": "2026-11-30"}, {"date": "2026-12-07", "end_time": None})
    assert made.status_code == 201, made.text
    first, second = [item["booking"] for item in made.json()["items"]]
    assert first["id"] != second["id"] and second["end_at"] is None and count(conn) == 2
    messages = conn.execute("SELECT COUNT(*) FROM telegram_message").fetchone()[0]

    clash = batch(setup, {"date": "2026-12-14"}, {"date": "2026-12-07", "start_time": "09:30", "end_time": "11:00"})
    assert code(clash) == (409, "booking_overlap")
    assert clash.json()["error"]["details"][0]["field"] == "items.1.start_time"
    assert count(conn) == 2  # item pertama ikut batal
    assert conn.execute("SELECT COUNT(*) FROM telegram_message").fetchone()[0] == messages

    assert code(batch(setup, {"date": "2026-12-14"}, {"date": "2026-12-14"})) == (422, "validation_error")
    same_week = batch(setup, {"date": "2026-12-14"}, {"date": "2026-12-15"})
    assert code(same_week) == (409, "weekly_category_limit") and count(conn) == 2


def test_kategori_sama_boleh_di_tanggal_sama_ditolak_di_tanggal_lain(setup, conn):
    first = post(setup, start_date="2026-12-14", end_date="2026-12-14")
    assert first.status_code == 201, first.text
    conn.execute("UPDATE booking SET status = 'active' WHERE id = ?", (first.json()["booking"]["id"],))
    again = post(setup, start_date="2026-12-14", end_date="2026-12-14", start_time="08:00", end_time="09:00")
    assert again.status_code == 201, again.text
    assert code(post(setup, start_date="2026-12-15", end_date="2026-12-15")) == (409, "weekly_category_limit")
    assert post(setup, start_date="2026-12-21", end_date="2026-12-21").status_code == 201


def test_pesanan_lintas_hari_baru_ditolak(setup):
    (client, csrf), _, _ = setup
    multi = dict(schedule_type="full_day", start_time=None, end_time=None, end_date="2026-11-24")
    assert code(post(setup, **multi)) == (422, "validation_error")
    booking_id = post(setup).json()["booking"]["id"]
    r = client.patch(f"/api/admin/bookings/{booking_id}", headers=hdr(csrf), json={
        "schedule_type": "full_day", "end_date": "2026-11-24"})
    assert r.status_code == 422 and r.json()["error"]["details"][0]["reason"] == "multi_day_replaced"


def driver_says(tclient, text):
    assert post_update(tclient, message_update(text)).status_code == 200


def test_tolak_dan_jadwal(setup, conn, tclient, tg):
    first = post(setup, start_date="2026-11-24", end_date="2026-11-24").json()["booking"]["id"]
    second = post(setup, start_date="2026-12-01", end_date="2026-12-01").json()["booking"]["id"]
    ask = conn.execute("SELECT text FROM telegram_message WHERE kind = 'booking_confirm_request'").fetchone()[0]
    assert "/tolak" in ask and ask.index("Kategori Tujuan:") < ask.index("\nTujuan:")  # U14, U17

    def last():
        return tg.sent[-1]["text"]

    driver_says(tclient, "/jadwal")
    assert last().index("24 Nov") < last().index("1 Des") and "Menunggu konfirmasi" in last()
    driver_says(tclient, "/tolak")
    assert last() == messages.TOLAK_NEED_REASON
    driver_says(tclient, "/tolak sakit")
    assert last() == messages.TOLAK_PICK  # dua menunggu, tanpa membalas pesan
    conn.execute("UPDATE booking SET status = 'active' WHERE id = ?", (first,))
    driver_says(tclient, "/tolak sakit")  # tinggal satu yang pending
    rows = {r["id"]: r for r in conn.execute("SELECT id, status, cancel_reason, cancelled_by FROM booking")}
    assert (rows[second]["status"], rows[second]["cancel_reason"], rows[second]["cancelled_by"]) == (
        "cancelled", "Ditolak driver: sakit", "driver")
    assert rows[first]["status"] == "active"
    assert conn.execute("SELECT COUNT(*) FROM telegram_message WHERE kind = 'booking_cancelled_by_driver'").fetchone()[0]
    driver_says(tclient, "/tolak lagi")
    assert last() == messages.TOLAK_NONE and rows[first]["status"] == "active"
    driver_says(tclient, "/jadwal")
    assert "Terkonfirmasi" in last() and "1 Des" not in last()
