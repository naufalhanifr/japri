"""PRD 20 (JAPRI-176): pengingat konfirmasi, jam 24:00, riwayat per tanggal, dan urut kolom."""
from datetime import timedelta
from io import BytesIO

from openpyxl import load_workbook

from app import outbox
from conftest import booking_body, flush, hdr, message_update, post_update
from test_admin_bot import setup  # noqa: F401


def _create(setup, tclient, **over):
    (client, csrf), driver, division_id = setup
    r = client.post("/api/admin/bookings", json=booking_body(driver["id"], division_id, **over), headers=hdr(csrf))
    assert r.status_code == 201, r.text
    return r.json()["booking"]


def _reminders(tg):
    return [m for m in tg.sent if "Pengingat: Menunggu Konfirmasi" in m["text"]]


def test_pengingat_tiap_5_menit_berhenti_setelah_dijawab(setup, tclient, tapp, tg, clock, conn):
    booking = _create(setup, tclient)
    flush(tapp)
    clock.advance(minutes=4, seconds=59)
    flush(tapp)
    assert not _reminders(tg)
    clock.advance(seconds=1)
    flush(tapp)
    flush(tapp)
    assert len(_reminders(tg)) == 1 and "/tolak" in _reminders(tg)[0]["text"]
    clock.advance(hours=1)  # restart lama: hanya satu, tidak menebus yang terlewat
    flush(tapp)
    flush(tapp)
    assert len(_reminders(tg)) == 2
    chat, message_id = conn.execute(
        "SELECT chat_id, telegram_message_id FROM telegram_message ORDER BY id DESC LIMIT 1").fetchone()
    post_update(tclient, message_update("/oke", user=chat, reply_to=message_id))
    assert conn.execute("SELECT status FROM booking WHERE id = ?", (booking["id"],)).fetchone()[0] == "active"
    clock.advance(minutes=10)
    flush(tapp)
    assert len(_reminders(tg)) == 2


def test_pengingat_berhenti_setelah_jadwal_lewat_dan_hitungan_ulang_saat_diubah(setup, tclient, tapp, tg, clock):
    (client, csrf), _, _ = setup
    booking = _create(setup, tclient, start_time="11:00", end_time="24:00")
    flush(tapp)
    clock.advance(minutes=4)
    client.patch(f"/api/admin/bookings/{booking['id']}", json={"notes": "baru"}, headers=hdr(csrf))
    clock.advance(minutes=4)
    flush(tapp)
    assert not _reminders(tg)
    clock.value += timedelta(days=1)
    flush(tapp)
    assert not _reminders(tg)


def test_pesan_yang_sudah_diklaim_proses_lain_tidak_dikirim_ulang(setup, tclient, tapp, tg, conn, clock):
    _create(setup, tclient)
    conn.execute("UPDATE telegram_message SET attempts = 1")
    before = len(tg.sent)
    outbox.send_pending(conn, tapp.state.telegram, clock)
    assert len(tg.sent) == before


def test_jam_selesai_24_00(setup, tclient, tapp, tg):
    (client, csrf), driver, _ = setup
    booking = _create(setup, tclient, start_time="23:00", end_time="24:00")
    assert booking["end_at"].startswith("2026-11-24T00:00")
    flush(tapp)
    assert any("23:00 - 24:00" in m["text"] for m in tg.sent)
    url = f"/api/admin/bookings/{booking['id']}"
    r = client.patch(url, json={"notes": "x"}, headers=hdr(csrf))
    assert r.status_code == 200 and r.json()["booking"]["end_at"] == booking["end_at"]
    r = client.patch(url, json={"start_time": "22:00"}, headers=hdr(csrf))
    assert r.status_code == 200 and r.json()["booking"]["end_at"] == booking["end_at"]
    check = client.get("/api/admin/bookings/overlap-check", params={
        "driver_id": driver["id"], "start_date": "2026-11-23", "end_date": "2026-11-23", "start_time": "23:30",
        "end_time": "24:00"})
    assert check.status_code == 200 and check.json()["count"] == 1
    assert client.patch(url, json={"start_time": "24:00"}, headers=hdr(csrf)).status_code == 422


def test_riwayat_satu_baris_per_tanggal_dan_urut_kolom(setup, tclient, conn, clock):
    (client, csrf), driver, _ = setup
    booking = _create(setup, tclient, start_time="20:45", end_time="22:00")
    other = _create(setup, tclient, start_time="12:00", end_time="13:00", destination="Aaa")
    # 7 Des 20:45 - 8 Des 06:08 versi jam tes: selesai ditandai esok paginya.
    conn.execute("UPDATE booking SET status = 'completed', completed_at = '2026-11-23T23:08:00Z' WHERE id = ?",
                 (booking["id"],))
    params = {"from": "2026-11-23", "to": "2026-11-24"}
    body = client.get("/api/admin/bookings", params=params).json()
    assert body["total"] == 3
    rows = [(i["id"], i["row_date"], i["row_start_at"][11:16], i["row_end_at"][11:16]) for i in body["items"]]
    assert rows == [(other["id"], "2026-11-23", "12:00", "13:00"), (booking["id"], "2026-11-23", "20:45", "00:00"),
                    (booking["id"], "2026-11-24", "00:00", "06:08")]
    page2 = client.get("/api/admin/bookings", params={**params, "page": 2, "page_size": 2}).json()
    assert page2["total"] == 3 and [i["row_date"] for i in page2["items"]] == ["2026-11-24"]
    assert client.get("/api/admin/bookings", params={"date": "2026-11-24"}).json()["total"] == 1
    by_destination = client.get("/api/admin/bookings", params={**params, "sort": "destination"}).json()["items"]
    assert by_destination[0]["id"] == other["id"]
    desc = client.get("/api/admin/bookings", params={**params, "sort": "time", "order": "desc"}).json()["items"]
    assert [i["row_start_at"][11:16] for i in desc] == ["20:45", "12:00", "00:00"]
    assert client.get("/api/admin/bookings", params={**params, "sort": "b.id; DROP"}).status_code == 422

    sheet = load_workbook(BytesIO(client.get("/api/admin/history/export", params={"month": "2026-11"}).content)).active
    mine = [r for r in sheet.iter_rows(min_row=2, values_only=True) if r[8] != "Aaa"]
    assert [(r[1].day, r[2].day, str(r[4])[:5]) for r in mine] == [(23, 23, "24:00"), (24, 24, "06:08")]
