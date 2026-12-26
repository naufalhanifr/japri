"""Konfirmasi /oke, pembatalan /cancel, dan regresi /selesai di chat privat driver (ADR-010, ADR-012, ARD 14.3)."""

import pytest

from conftest import (
    ADMIN_TG, DRIVER_CHAT, GROUP_ID, booking_body, callback_update, flush, group_update, hdr, link_driver, make_booking,
    make_driver, message_update, post_update,
)

OTHER_CHAT = 5002


@pytest.fixture
def setup(tsession, conn, division_id):
    driver = make_driver(tsession)
    link_driver(conn, driver["id"])
    return tsession, driver, division_id


def pending(setup, **kw):
    session, driver, division_id = setup
    return make_booking(session, driver["id"], division_id, confirm=False, **kw)["booking"]


def status_of(conn, booking_id):
    return conn.execute("SELECT status FROM booking WHERE id = ?", (booking_id,)).fetchone()[0]


def last_private(tg, chat=DRIVER_CHAT):
    return tg.to(chat)[-1]["text"]


# --- /oke ---

def test_oke_confirms_web_booking_and_tells_the_group(setup, tclient, tapp, tg, conn):
    b = pending(setup)
    flush(tapp)
    tg.sent.clear()
    post_update(tclient, message_update("/oke"))
    row = conn.execute("SELECT status, ack_at FROM booking WHERE id = ?", (b["id"],)).fetchone()
    assert row["status"] == "active" and row["ack_at"] is not None
    assert last_private(tg) == "Jadwal diterima: Senin, 23 Nov · 14:00–16:00 · Bandara Halim. Terima kasih."
    audit = conn.execute("SELECT actor_type, actor_driver_id FROM audit_log WHERE action = 'confirm'").fetchone()
    assert tuple(audit) == ("driver", setup[1]["id"])
    flush(tapp)
    assert tg.to(GROUP_ID)[-1]["text"].startswith("<b>Jadwal Diterima</b>\n---\nDriver: Budi Santoso")
    kinds = [r["kind"] for r in conn.execute("SELECT kind FROM telegram_message ORDER BY id")]
    assert kinds == ["booking_confirm_request", "booking_created", "booking_confirmed"]


def test_oke_confirms_group_booking_the_same_way(setup, tclient, tapp, tg, conn):
    conn.execute("UPDATE admin SET telegram_user_id = ? WHERE role = 'admin'", (ADMIN_TG,))
    session, driver, _ = setup
    client, csrf = session
    client.patch(f"/api/admin/drivers/{driver['id']}", json={"command_alias": "budi"}, headers=hdr(csrf))
    post_update(tclient, group_update("/budi Bandara; besok 14:00-16:00; Maya; Operasional"))
    post_update(tclient, message_update("/oke"))
    [b] = conn.execute("SELECT status, source FROM booking").fetchall()
    assert (b["status"], b["source"]) == ("active", "telegram_group")
    flush(tapp)
    assert "Jadwal Diterima" in tg.to(GROUP_ID)[-1]["text"]


def test_oke_twice_confirms_once(setup, tclient, tapp, tg, conn):
    pending(setup)
    post_update(tclient, message_update("/oke"))
    before = conn.execute("SELECT COUNT(*) FROM telegram_message").fetchone()[0], conn.execute("SELECT COUNT(*) FROM audit_log").fetchone()[0]
    post_update(tclient, message_update("/oke"))
    assert last_private(tg) == "Tidak ada pesanan yang menunggu konfirmasi."
    after = conn.execute("SELECT COUNT(*) FROM telegram_message").fetchone()[0], conn.execute("SELECT COUNT(*) FROM audit_log").fetchone()[0]
    assert after == before


def test_oke_with_reply_to_an_already_confirmed_booking_says_so(setup, tclient, tapp, tg, conn):
    pending(setup)
    flush(tapp)
    request = tg.to(DRIVER_CHAT)[0]
    post_update(tclient, message_update("/oke"))
    post_update(tclient, message_update("/oke", reply_to=request["message_id"]))
    assert last_private(tg) == "Pesanan ini sudah dikonfirmasi."


def test_oke_with_two_pending_needs_a_reply(setup, tclient, tapp, tg, conn):
    first = pending(setup)
    second = pending(setup, start_time="17:00", end_time="18:00")
    flush(tapp)
    one, two = tg.to(DRIVER_CHAT)
    post_update(tclient, message_update("/oke"))
    assert last_private(tg) == "Balas pesan pesanan yang dimaksud dengan /oke."
    assert [status_of(conn, b["id"]) for b in (first, second)] == ["pending", "pending"]
    post_update(tclient, message_update("/oke", reply_to=two["message_id"]))
    assert [status_of(conn, b["id"]) for b in (first, second)] == ["pending", "active"]
    assert one["message_id"] != two["message_id"]


def test_oke_on_cancelled_booking_is_refused(setup, tclient, tapp, tg, conn):
    session, _, _ = setup
    b = pending(setup)
    flush(tapp)
    request = tg.to(DRIVER_CHAT)[0]
    session[0].post(f"/api/admin/bookings/{b['id']}/cancel", headers=hdr(session[1]))
    post_update(tclient, message_update("/oke", reply_to=request["message_id"]))
    assert last_private(tg) == "Pesanan ini sudah dibatalkan."
    assert status_of(conn, b["id"]) == "cancelled"


def test_oke_from_an_account_that_is_not_linked_is_ignored(setup, tclient, tg, conn):
    b = pending(setup)
    sent = len(tg.sent)
    post_update(tclient, message_update("/oke", user=7777))
    assert status_of(conn, b["id"]) == "pending" and len(tg.sent) == sent


def test_oke_from_another_driver_never_touches_this_booking(setup, tclient, tapp, tg, conn):
    session, _, _ = setup
    b = pending(setup)
    other = make_driver(session[0:2], name="Andi", phone="0811111111", vehicle_plate="B 9 ZZ", command_alias="andi")
    link_driver(conn, other["id"], chat_id=OTHER_CHAT)
    post_update(tclient, message_update("/oke", user=OTHER_CHAT))
    assert status_of(conn, b["id"]) == "pending"
    assert last_private(tg, OTHER_CHAT) == "Tidak ada pesanan yang menunggu konfirmasi."


def test_oke_on_legacy_overlap_is_refused_and_booking_stays_pending(setup, tclient, tg, conn):
    session, driver, division_id = setup
    b = pending(setup)
    conn.execute(
        "INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, status, "
        "created_by_admin_id, created_at, updated_at) SELECT driver_id, 'M', division_id, 'T', 'per_jam', start_at, end_at, "
        "'active', created_by_admin_id, created_at, updated_at FROM booking WHERE id = ?", (b["id"],))
    post_update(tclient, message_update("/oke"))
    assert status_of(conn, b["id"]) == "pending"
    assert last_private(tg) == "Pesanan ini bentrok dengan pesanan lain milik Anda. Minta admin mengubah jadwalnya."


# --- /cancel ---

def test_cancel_by_driver_stores_reason_tells_group_and_hides_it_from_public(setup, tclient, tapp, tg, conn):
    session, driver, _ = setup
    b = pending(setup)
    post_update(tclient, message_update("/oke"))
    post_update(tclient, message_update("/cancel Mobil <sedang> di bengkel & rusak"))
    row = conn.execute("SELECT status, cancelled_by, cancel_reason FROM booking WHERE id = ?", (b["id"],)).fetchone()
    assert tuple(row) == ("cancelled", "driver", "Mobil <sedang> di bengkel & rusak")
    assert last_private(tg) == "Pesanan dibatalkan: Senin, 23 Nov · 14:00–16:00 · Bandara Halim. Grup sudah diberi tahu."
    audit = conn.execute("SELECT actor_type, after_json FROM audit_log WHERE action = 'cancel'").fetchone()
    assert audit["actor_type"] == "driver" and "Mobil <sedang> di bengkel & rusak" in audit["after_json"]
    flush(tapp)
    text = tg.to(GROUP_ID)[-1]["text"]
    assert text == (
        "<b>Pesanan Dibatalkan</b>\n---\nDriver: Budi Santoso\nHari: Senin, 23 November 2026\nJam: 14:00 - 16:00\n"
        "Pemesan: Maya (Operasional)\nKategori Tujuan: Uji 2\nTujuan: Bandara Halim\nCatatan: -\n"
        "Alasan: Mobil &lt;sedang&gt; di bengkel &amp; rusak\n---\nPembuat: Admin Uji (admin)")
    admin = session[0].get(f"/api/admin/bookings/{b['id']}").json()
    assert (admin["status"], admin["cancelled_by"], admin["cancel_reason"]) == ("dibatalkan", "driver", "Mobil <sedang> di bengkel & rusak")
    for url in ("/dashboard", "/schedule?from=2026-11-01&to=2026-11-30", "/history", "/history?status=dibatalkan"):
        assert "bengkel" not in tclient.get("/api/public" + url).text, url
    assert "cancel_reason" not in tclient.get("/api/public/history").text


def test_cancel_by_admin_has_no_reason(setup, tclient, tapp, tg, conn):
    session, _, _ = setup
    b = pending(setup)
    r = session[0].post(f"/api/admin/bookings/{b['id']}/cancel", headers=hdr(session[1])).json()
    assert (r["cancelled_by"], r["cancel_reason"]) == ("admin", None)


def test_cancel_needs_a_reason_of_one_to_200_characters(setup, tclient, tapp, tg, conn):
    b = pending(setup)
    post_update(tclient, message_update("/cancel"))
    assert last_private(tg) == "Tulis alasannya setelah /cancel. Contoh: /cancel Mobil sedang di bengkel"
    post_update(tclient, message_update("/cancel    "))
    assert last_private(tg).startswith("Tulis alasannya")
    post_update(tclient, message_update("/cancel " + "a" * 201))
    assert last_private(tg) == "Alasan maksimal 200 karakter."
    assert status_of(conn, b["id"]) == "pending"
    post_update(tclient, message_update("/cancel " + "a" * 200))
    assert status_of(conn, b["id"]) == "cancelled"


def test_cancel_without_reply_needs_exactly_one_cancellable_booking(setup, tclient, tapp, tg, conn):
    session, driver, division_id = setup
    post_update(tclient, message_update("/cancel Sakit"))
    assert last_private(tg) == "Tidak ada pesanan yang bisa dibatalkan."
    a = pending(setup)
    scheduled = make_booking(session, driver["id"], division_id, start_time="17:00", end_time="18:00")["booking"]
    flush(tapp)
    post_update(tclient, message_update("/cancel Sakit"))
    assert last_private(tg).startswith("Ada lebih dari satu pesanan yang bisa dibatalkan.")
    assert [status_of(conn, x["id"]) for x in (a, scheduled)] == ["pending", "active"]
    request = next(m for m in tg.to(DRIVER_CHAT) if "Konfirmasi Pesanan" in m["text"])
    post_update(tclient, message_update("/cancel Sakit", reply_to=request["message_id"]))
    assert [status_of(conn, x["id"]) for x in (a, scheduled)] == ["cancelled", "active"]


def test_cancel_refuses_running_and_closed_bookings(setup, tclient, tapp, tg, conn):
    session, driver, division_id = setup
    running = make_booking(session, driver["id"], division_id, start_time="09:00", end_time="12:00")["booking"]
    post_update(tclient, message_update("/cancel Sakit"))
    assert last_private(tg) == "Tidak ada pesanan yang bisa dibatalkan."  # Berjalan tidak ikut dipilih
    assert status_of(conn, running["id"]) == "active"
    tg.sent.clear()
    # Booking Berjalan yang dipilih lewat balasan pesan ditolak dengan alasan yang jelas.
    conn.execute(
        "INSERT INTO telegram_message (driver_id, booking_id, kind, to_group, chat_id, text, status, telegram_message_id, "
        "created_at) VALUES (?, ?, 'booking_updated', 0, ?, 't', 'sent', 4242, '2026-11-23T00:00:00Z')",
        (driver["id"], running["id"], DRIVER_CHAT))
    post_update(tclient, message_update("/cancel Sakit", reply_to=4242))
    assert last_private(tg) == ("Pesanan ini sedang berjalan, jadi tidak bisa dibatalkan. "
                                "Kirim Selesai jika sudah selesai, atau hubungi admin.")
    session[0].post(f"/api/admin/bookings/{running['id']}/complete", headers=hdr(session[1]))
    post_update(tclient, message_update("/cancel Sakit", reply_to=4242))
    assert last_private(tg) == "Pesanan ini sudah Selesai."
    assert status_of(conn, running["id"]) == "completed"


def test_cancel_loses_race_against_admin(setup, tclient, tapp, tg, conn):
    session, _, _ = setup
    b = pending(setup)
    flush(tapp)
    request = tg.to(DRIVER_CHAT)[0]
    session[0].post(f"/api/admin/bookings/{b['id']}/cancel", headers=hdr(session[1]))
    post_update(tclient, message_update("/cancel Sakit", reply_to=request["message_id"]))
    assert last_private(tg) == "Pesanan ini sudah Dibatalkan."
    row = conn.execute("SELECT cancelled_by, cancel_reason FROM booking WHERE id = ?", (b["id"],)).fetchone()
    assert tuple(row) == ("admin", None)


def test_cancel_never_touches_another_drivers_booking(setup, tclient, tapp, tg, conn):
    session, _, division_id = setup
    other = make_driver(session, name="Andi", phone="0811111111", vehicle_plate="B 9 ZZ", command_alias="andi")
    link_driver(conn, other["id"], chat_id=OTHER_CHAT)
    theirs = make_booking(session, other["id"], division_id, confirm=False)["booking"]
    flush(tapp)
    post_update(tclient, message_update("/cancel Sakit", reply_to=tg.to(OTHER_CHAT)[0]["message_id"]))
    assert status_of(conn, theirs["id"]) == "pending"
    assert last_private(tg) == "Tidak ada pesanan yang bisa dibatalkan."


def test_cancel_in_a_chat_that_is_not_the_linked_chat_is_ignored(setup, tclient, tg, conn):
    b = pending(setup)
    sent = len(tg.sent)
    post_update(tclient, message_update("/cancel Sakit", chat=-100123, chat_type="private"))
    assert status_of(conn, b["id"]) == "pending" and len(tg.sent) == sent


# --- /selesai tidak boleh menutup booking yang belum mulai (FR-15, ARD 14.3) ---

def test_selesai_ignores_a_scheduled_booking_tomorrow(setup, tclient, tg, conn):
    session, driver, division_id = setup
    b = make_booking(session, driver["id"], division_id, start_date="2026-11-24", end_date="2026-11-24")["booking"]
    for text in ("Selesai", "/selesai", "selesai"):
        post_update(tclient, message_update(text))
        assert last_private(tg) == "Tidak ada pesanan yang sedang berjalan."
    assert status_of(conn, b["id"]) == "active"


def test_selesai_closes_only_the_running_booking_when_a_scheduled_one_exists(setup, tclient, tapp, tg, conn):
    session, driver, division_id = setup
    running = make_booking(session, driver["id"], division_id, start_time="08:00", end_time="09:00")["booking"]
    scheduled = make_booking(session, driver["id"], division_id)["booking"]
    post_update(tclient, message_update("Selesai"))
    assert [status_of(conn, b["id"]) for b in (running, scheduled)] == ["completed", "active"]
    assert tg.sent[-1]["markup"] is None


def test_done_button_for_scheduled_or_pending_booking_changes_nothing(setup, tclient, tapp, tg, conn):
    session, driver, division_id = setup
    scheduled = make_booking(session, driver["id"], division_id)["booking"]
    waiting = make_booking(session, driver["id"], division_id, confirm=False, start_time="17:00", end_time="18:00")["booking"]
    post_update(tclient, callback_update(f"done:{scheduled['id']}"))
    assert last_private(tg) == "Pesanan ini belum berjalan, jadi belum bisa ditandai selesai."
    post_update(tclient, callback_update(f"done:{waiting['id']}"))
    assert last_private(tg) == "Pesanan ini belum dikonfirmasi, jadi belum bisa ditandai selesai. Kirim /oke untuk menerimanya."
    assert [status_of(conn, b["id"]) for b in (scheduled, waiting)] == ["active", "pending"]
    assert conn.execute("SELECT COUNT(*) FROM audit_log WHERE action = 'complete'").fetchone()[0] == 0


def test_selesai_boundary_is_start_at_or_before_now(setup, tclient, tg, conn, clock):
    session, driver, division_id = setup
    exact = make_booking(session, driver["id"], division_id, start_time="10:00", end_time="10:30")["booking"]
    later = make_booking(session, driver["id"], division_id, start_time="10:30", end_time="11:00")["booking"]
    post_update(tclient, callback_update(f"done:{later['id']}"))
    assert status_of(conn, later["id"]) == "active"
    post_update(tclient, callback_update(f"done:{exact['id']}"))
    assert status_of(conn, exact["id"]) == "completed"


def test_selesai_near_midnight_uses_utc_instants_not_wib_dates(setup, tclient, tg, conn):
    session, driver, division_id = setup
    # 01:30 WIB 24 Nov = 18:30Z 23 Nov. Sekarang 10:00 WIB 23 Nov, jadi besok dini hari belum mulai.
    b = make_booking(session, driver["id"], division_id, start_date="2026-11-24", end_date="2026-11-24",
                     start_time="01:30", end_time="02:30")["booking"]
    assert conn.execute("SELECT start_at FROM booking WHERE id = ?", (b["id"],)).fetchone()[0] == "2026-11-23T18:30:00Z"
    post_update(tclient, callback_update(f"done:{b['id']}"))
    assert status_of(conn, b["id"]) == "active"


def test_admin_complete_rejects_scheduled_and_pending(setup, conn):
    session, driver, division_id = setup
    client, csrf = session
    scheduled = make_booking(session, driver["id"], division_id)["booking"]
    waiting = make_booking(session, driver["id"], division_id, confirm=False, start_time="17:00", end_time="18:00")["booking"]
    r = client.post(f"/api/admin/bookings/{scheduled['id']}/complete", headers=hdr(csrf))
    assert (r.status_code, r.json()["error"]["code"]) == (409, "booking_not_started")
    r = client.post(f"/api/admin/bookings/{waiting['id']}/complete", headers=hdr(csrf))
    assert (r.status_code, r.json()["error"]["code"]) == (409, "booking_not_active")
    assert [status_of(conn, b["id"]) for b in (scheduled, waiting)] == ["active", "pending"]


def test_completion_message_to_group_for_driver_and_admin(setup, tclient, tapp, tg, conn):
    session, driver, division_id = setup
    by_driver = make_booking(session, driver["id"], division_id, start_time="08:00", end_time="09:00")["booking"]
    by_admin = make_booking(session, driver["id"], division_id, start_time="09:00", end_time="10:00")["booking"]
    flush(tapp)
    post_update(tclient, callback_update(f"done:{by_driver['id']}"))
    session[0].post(f"/api/admin/bookings/{by_admin['id']}/complete", headers=hdr(session[1]))
    flush(tapp)
    assert tg.to(GROUP_ID)[-2]["text"].startswith("<b>Pesanan Selesai</b>\n---\nDriver: Budi Santoso")
    assert tg.to(GROUP_ID)[-1]["text"].startswith("<b>Pesanan Selesai</b>\n---\nDriver: Budi Santoso")
    assert "Pesanan Selesai" in tg.to(DRIVER_CHAT)[-1]["text"]
    kinds = [r["kind"] for r in conn.execute("SELECT kind FROM telegram_message WHERE status != 'skipped' ORDER BY id")]
    assert kinds == ["booking_created", "booking_created",
                     "booking_completed_by_driver", "booking_completed_by_admin", "booking_completed_by_admin"]


def test_help_lists_the_three_commands(setup, tclient, tg):
    post_update(tclient, message_update("halo"))
    assert last_private(tg) == "Kirim /jadwal untuk melihat jadwal, /oke untuk menerima pesanan, /tolak dan alasannya untuk menolak, <b>Selesai</b> untuk menutup pesanan, atau /cancel dan alasannya untuk membatalkan."


def test_selesai_pada_menit_ganjil_lewat_web_dan_bot(setup, tclient, tapp, tg, conn, clock):
    session, driver, division_id = setup
    by_bot = make_booking(session, driver["id"], division_id, start_time="08:00", end_time="09:00")["booking"]
    by_web = make_booking(session, driver["id"], division_id, start_time="09:00", end_time=None, end_date=None)["booking"]
    clock.advance(minutes=17)  # 10:17 WIB: jam aktual bebas, bukan kelipatan 30 menit
    post_update(tclient, callback_update(f"done:{by_bot['id']}"))
    r = session[0].post(f"/api/admin/bookings/{by_web['id']}/complete", headers=hdr(session[1]))
    assert r.status_code == 200, r.text
    rows = conn.execute("SELECT status, completed_at FROM booking WHERE id IN (?, ?)", (by_bot["id"], by_web["id"])).fetchall()
    assert [tuple(x) for x in rows] == [("completed", "2026-11-23T03:17:00Z")] * 2
    assert conn.execute("SELECT end_at FROM booking WHERE id = ?", (by_web["id"],)).fetchone()[0] == "2026-11-23T03:17:00Z"
