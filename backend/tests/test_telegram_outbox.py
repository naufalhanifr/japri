import pytest

from app.telegram import TelegramError
from conftest import DRIVER_CHAT, GROUP_ID, booking_body, flush, hdr, link_driver, make_booking, make_driver


@pytest.fixture
def setup(tsession, conn, division_id):
    driver = make_driver(tsession)
    link_driver(conn, driver["id"])
    return tsession, driver, division_id


def rows(conn, **where):
    sql = "SELECT * FROM telegram_message"
    if where:
        sql += " WHERE " + " AND ".join(f"{k} = ?" for k in where)
    return conn.execute(sql + " ORDER BY id", tuple(where.values())).fetchall()


def test_create_sends_private_and_group_message_without_phone(setup, tapp, tg, conn):
    session, driver, division_id = setup
    body = make_booking(session, driver["id"], division_id, confirm=False, notes="Bawa dokumen")
    assert body["telegram"] == {"status": "pending", "error_code": None}
    assert (rows(conn)[0]["status"], rows(conn)[0]["kind"], rows(conn)[0]["to_group"]) == ("pending", "booking_confirm_request", 0)
    assert flush(tapp) == 2
    [msg] = tg.to(DRIVER_CHAT)
    for needle in ("Konfirmasi Pesanan", "Senin, 23 November 2026", "14:00 - 16:00", "Bandara Halim", "Maya", "Operasional",
                   "Bawa dokumen", "Balas /oke untuk menerima jadwal ini, atau /tolak dan alasannya untuk menolak."):
        assert needle in msg["text"]
    assert "0812" not in msg["text"]
    assert rows(conn)[0]["status"] == "sent" and rows(conn)[0]["attempts"] == 1
    assert flush(tapp) == 0
    assert len(tg.sent) == 2


def test_edit_sends_update_and_no_change_edit_sends_nothing(setup, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    booking = make_booking((client, csrf), driver["id"], division_id)["booking"]
    flush(tapp)
    url = f"/api/admin/bookings/{booking['id']}"
    same = client.patch(url, json={"destination": "Bandara Halim"}, headers=hdr(csrf))
    assert same.status_code == 200 and same.json()["telegram"] is None
    assert len(rows(conn)) == 2
    r = client.patch(url, json={"destination": "Kantor Pusat", "start_time": "15:00", "end_time": "17:00"}, headers=hdr(csrf))
    assert r.json()["telegram"]["status"] == "pending"
    flush(tapp)
    text = tg.to(DRIVER_CHAT)[-1]["text"]
    assert "Jadwal Diubah" in text and "Kantor Pusat" in text and "15:00 - 17:00" in text
    assert "\nBerubah: Tujuan dari Bandara Halim jadi Kantor Pusat\n" in text
    assert "\nBerubah: Jadwal dari 23 Nov 2026 14:00 - 16:00 jadi 23 Nov 2026 15:00 - 17:00\n" in text
    group = tg.to(GROUP_ID)[-1]["text"]  # perubahan jadwal juga ke grup (ARD 32 M4)
    assert group.startswith("<b>Jadwal Diubah</b>\n---\n") and "Berubah: Tujuan dari" in group


def test_editing_completed_booking_is_refused_and_sends_nothing(setup, tapp, tg, conn, clock):
    (client, csrf), driver, division_id = setup
    booking = make_booking((client, csrf), driver["id"], division_id, start_time="09:00", end_time="11:00")["booking"]
    assert client.post(f"/api/admin/bookings/{booking['id']}/complete", headers=hdr(csrf)).status_code == 200
    flush(tapp)
    sent = len(tg.sent)
    r = client.patch(f"/api/admin/bookings/{booking['id']}", json={"destination": "Kantor Cabang"}, headers=hdr(csrf))
    assert (r.status_code, r.json()["error"]["code"]) == (409, "booking_completed")
    flush(tapp)
    assert len(tg.sent) == sent


def test_admin_complete_sends_message_to_driver(setup, tapp, tg):
    (client, csrf), driver, division_id = setup
    booking = make_booking((client, csrf), driver["id"], division_id, start_time="09:00", end_time="11:00")["booking"]
    client.post(f"/api/admin/bookings/{booking['id']}/complete", headers=hdr(csrf))
    flush(tapp)
    assert all("Pesanan Selesai" in message["text"] for message in tg.sent[-2:])


def test_driver_change_cancels_old_and_notifies_new(setup, tapp, tg, conn):
    (client, csrf), old, division_id = setup
    new = make_driver((client, csrf), name="Sari", phone="0899-1111-2222", vehicle_plate="B 9 YY")
    link_driver(conn, new["id"], chat_id=5002)
    booking = make_booking((client, csrf), old["id"], division_id)["booking"]
    flush(tapp)
    r = client.patch(f"/api/admin/bookings/{booking['id']}", json={"driver_id": new["id"]}, headers=hdr(csrf))
    assert r.status_code == 200
    flush(tapp)
    assert "Pesanan Dibatalkan" in tg.to(DRIVER_CHAT)[-1]["text"] and "Bandara Halim" in tg.to(DRIVER_CHAT)[-1]["text"]
    assert "Konfirmasi Pesanan" in tg.to(5002)[-1]["text"]


def test_cancel_sends_cancel_message(setup, tapp, tg):
    (client, csrf), driver, division_id = setup
    booking = make_booking((client, csrf), driver["id"], division_id)["booking"]
    flush(tapp)
    assert client.post(f"/api/admin/bookings/{booking['id']}/cancel", headers=hdr(csrf)).status_code == 200
    flush(tapp)
    assert "Pesanan Dibatalkan" in tg.sent[-1]["text"]


def test_cancel_before_sending_skips_stale_message_but_sends_cancel(setup, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    booking = make_booking((client, csrf), driver["id"], division_id)["booking"]
    client.post(f"/api/admin/bookings/{booking['id']}/cancel", headers=hdr(csrf))
    flush(tapp)
    assert [r["status"] for r in rows(conn)] == ["skipped", "skipped", "sent"]
    assert len(tg.sent) == 1 and "Dibatalkan" in tg.sent[0]["text"]


def test_unlinked_driver_cannot_be_booked_and_nothing_is_queued(tsession, tapp, tg, conn, division_id):
    driver = make_driver(tsession)
    client, csrf = tsession
    r = client.post("/api/admin/bookings", json=booking_body(driver["id"], division_id), headers=hdr(csrf))
    assert r.status_code == 422 and r.json()["error"]["code"] == "driver_not_linked"
    assert flush(tapp) == 0 and tg.sent == []
    assert conn.execute("SELECT COUNT(*) FROM booking").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM telegram_message").fetchone()[0] == 0


def test_confirm_request_is_skipped_when_booking_is_no_longer_pending(setup, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    make_booking((client, csrf), driver["id"], division_id)  # dikonfirmasi lewat DB sebelum worker mengirim
    flush(tapp)
    assert [(r["kind"], r["status"]) for r in rows(conn)] == [
        ("booking_confirm_request", "skipped"), ("booking_created", "sent")]
    assert len(tg.sent) == 1


def test_failed_private_message_is_logged_with_not_linked_when_link_is_gone(setup, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    conn.execute("DELETE FROM driver_telegram_link")
    conn.execute("INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, "
                 "status, created_by_admin_id, created_at, updated_at) VALUES (?, 'M', ?, 'T', 'per_jam', '2026-11-23T07:00:00Z', "
                 "'2026-11-23T08:00:00Z', 'active', 1, '2026-11-23T00:00:00Z', '2026-11-23T00:00:00Z')", (driver["id"], division_id))
    r = client.post("/api/admin/bookings/1/cancel", headers=hdr(csrf))
    assert r.status_code == 200
    log = client.get("/api/admin/telegram-messages", params={"status": "failed"}).json()
    assert log["failed_count"] == 1 and log["items"][0]["error_code"] == "not_linked"


def test_telegram_failure_never_blocks_saving_and_is_not_retried(setup, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    tg.fail[DRIVER_CHAT] = TelegramError("forbidden", "Forbidden: bot was blocked by the user")
    r = client.post("/api/admin/bookings", json=booking_body(driver["id"], division_id), headers=hdr(csrf))
    assert r.status_code == 201
    flush(tapp)
    row = rows(conn)[0]
    assert (row["status"], row["error_code"], row["attempts"]) == ("failed", "forbidden", 1)
    tg.fail.clear()
    flush(tapp)
    flush(tapp)
    assert len(tg.sent) == 1 and rows(conn)[0]["attempts"] == 1
    item = client.get("/api/admin/telegram-messages", params={"status": "failed"}).json()["items"][0]
    assert item["error_detail"] == "Forbidden: bot was blocked by the user"
    assert item["driver"]["name"] == "Budi Santoso" and item["booking"]["destination"] == "Bandara Halim"
    detail = client.get(f"/api/admin/bookings/{r.json()['booking']['id']}").json()
    assert detail["telegram"] == {"status": "sent", "error_code": None}


def test_messages_sent_in_order_per_driver(setup, tapp, tg):
    (client, csrf), driver, division_id = setup
    booking = make_booking((client, csrf), driver["id"], division_id, confirm=False)["booking"]
    client.patch(f"/api/admin/bookings/{booking['id']}", json={"destination": "X"}, headers=hdr(csrf))
    flush(tapp)
    assert "Konfirmasi Pesanan" in tg.sent[0]["text"]
    changed = tg.to(DRIVER_CHAT)[-1]["text"]
    assert changed.startswith("<b>Jadwal Diubah, Mohon Konfirmasi</b>\n---\nDriver:")
    assert "\nBerubah: Tujuan dari Bandara Halim jadi X\n---\nPembuat:" in changed
    assert changed.endswith("Balas /oke untuk menerima jadwal ini, atau /tolak dan alasannya untuk menolak.")


def test_message_log_filters_and_paginates(setup, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    b1 = make_booking((client, csrf), driver["id"], division_id, confirm=False)["booking"]
    make_booking((client, csrf), driver["id"], division_id, confirm=False, start_time="17:00", end_time="18:00")
    flush(tapp)
    all_items = client.get("/api/admin/telegram-messages").json()
    assert all_items["total"] == 4 and all_items["items"][0]["id"] > all_items["items"][1]["id"]
    one = client.get("/api/admin/telegram-messages", params={"booking_id": b1["id"]}).json()
    assert one["total"] == 2
    assert client.get("/api/admin/telegram-messages", params={"status": "sent"}).json()["total"] == 4
    assert client.get("/api/admin/telegram-messages", params={"status": "pending"}).json()["total"] == 0
    assert client.get("/api/admin/telegram-messages", params={"status": "oops"}).status_code == 422


def test_message_html_is_escaped(setup, tapp, tg):
    (client, csrf), driver, division_id = setup
    make_booking((client, csrf), driver["id"], division_id, confirm=False, destination="<b>x</b> & y")
    flush(tapp)
    assert "&lt;b&gt;x&lt;/b&gt; &amp; y" in tg.sent[0]["text"]


def test_worker_prunes_webhook_updates_older_than_seven_days(tapp, conn, clock):
    conn.execute("INSERT INTO telegram_update (update_id, received_at) VALUES (1, '2026-11-10T00:00:00Z'), (2, '2026-11-20T00:00:00Z')")
    flush(tapp)
    assert [r[0] for r in conn.execute("SELECT update_id FROM telegram_update")] == [2]


def test_message_log_is_newest_first_with_total(setup, tapp):
    (client, csrf), driver, division_id = setup
    for h in (11, 13, 15):
        make_booking((client, csrf), driver["id"], division_id, confirm=False, start_time=f"{h:02}:00", end_time=f"{h + 1:02}:00")
    page = client.get("/api/admin/telegram-messages", params={"page": 1, "page_size": 2}).json()
    assert (page["total"], page["page"], page["page_size"]) == (6, 1, 2)
    assert [i["id"] for i in page["items"]] == [6, 5]
    assert [i["id"] for i in client.get("/api/admin/telegram-messages", params={"page": 2, "page_size": 2}).json()["items"]] == [4, 3]
