"""Temuan QA 2026-12-12 (JAPRI-192, JAPRI-193)."""
import pytest

from app import bookings, messages
from app.audit import Actor
from app.telegram import TelegramError
from app.errors import AppError
from app.notifier import NullNotifier
from conftest import DRIVER_CHAT, GROUP_ID, booking_body, group_update, hdr, make_booking, make_driver, message_update, post_update
from test_admin_bot import ADMIN_CHAT, bot, link_admin, setup  # noqa: F401
from test_telegram_group import grp  # noqa: F401


def test_pesanan_menunggu_dihitung_terbuka_saat_driver_dinonaktifkan(session, division_id):
    client, csrf = session
    d = make_driver(session)
    make_booking(session, d["id"], division_id, confirm=False)
    r = client.patch(f"/api/admin/drivers/{d['id']}", json={"is_active": False}, headers=hdr(csrf))
    assert r.json()["warnings"] == ["has_open_bookings"] and r.json()["open_bookings_count"] == 1


def test_label_status_memakai_istilah_glosarium(session, division_id):
    from app.bookings import STATUS_LABELS
    assert STATUS_LABELS == {"terjadwal": "Terkonfirmasi", "berjalan": "Sedang Jalan", "selesai": "Selesai",
                             "dibatalkan": "Dibatalkan", "menunggu_konfirmasi": "Menunggu Konfirmasi"}


def test_galat_lintas_hari_tanpa_istilah_teknis():
    from datetime import date, time

    import pytest

    from app.bookings import schedule
    from app.errors import AppError
    with pytest.raises(AppError) as caught:
        schedule(date(2026, 11, 24), time(9), date(2026, 11, 25), time(10))
    assert "day_slots" not in caught.value.message


def _pending(setup):
    (client, csrf), driver, division_id = setup
    r = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(driver["id"], division_id))
    assert r.status_code == 201, r.text
    return r.json()["booking"]["id"]


def _status(conn, booking_id):
    return conn.execute("SELECT status FROM booking WHERE id = ?", (booking_id,)).fetchone()[0]


def test_oke_driver_ditolak_bila_jadwal_sudah_lewat(setup, tclient, tg, clock, conn):
    booking = _pending(setup)
    clock.advance(hours=7)  # 17:00 WIB, lewat jam selesai 16:00
    assert post_update(tclient, message_update("/oke")).status_code == 200
    assert tg.sent[-1]["text"] == messages.OKE_PAST and _status(conn, booking) == "pending"


def test_oke_admin_dan_confirm_ditolak_bila_jadwal_sudah_lewat(setup, tclient, tg, clock, conn):
    booking = _pending(setup)
    link_admin(conn)
    clock.advance(hours=7)
    bot(tclient, "/oke")
    assert tg.to(ADMIN_CHAT)[-1]["text"] == messages.OKE_NONE and _status(conn, booking) == "pending"
    with pytest.raises(AppError) as caught:
        bookings.confirm(conn, Actor.admin(1, "a@b.c"), clock(), NullNotifier(), booking)
    assert caught.value.code == "booking_schedule_passed" and _status(conn, booking) == "pending"


def test_oke_masih_diterima_sebelum_jam_selesai(setup, tclient, clock, conn):
    booking = _pending(setup)
    clock.advance(hours=5, minutes=59)  # 15:59 WIB
    post_update(tclient, message_update("/oke"))
    assert _status(conn, booking) == "active"


def test_riwayat_dibatalkan_tanpa_jam_selesai_hari_ini_ditolak(setup):
    (client, csrf), driver, division_id = setup
    body = booking_body(driver["id"], division_id, start_date="2026-11-23", end_date=None, start_time="08:00",
                        end_time=None, status="dibatalkan")
    r = client.post("/api/admin/history", headers=hdr(csrf), json=body)
    assert r.status_code == 422 and r.json()["error"]["code"] == "end_in_future"
    yesterday = client.post("/api/admin/history", headers=hdr(csrf), json={**body, "start_date": "2026-11-22"})
    assert yesterday.status_code == 201, yesterday.text


def test_tanggal_grup_tanpa_tahun_yang_sudah_lewat_dibaca_tahun_depan(grp, tclient, conn):
    post_update(tclient, group_update("/budi Bandara Halim; 5 Jan 14:00-16:00; Maya; Operasional"))
    start = conn.execute("SELECT start_at FROM booking").fetchone()[0]
    assert start == "2027-01-05T07:00:00Z"


def _confirmed(setup, **kw):
    (client, csrf), driver, division_id = setup
    r = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(driver["id"], division_id, **kw))
    booking = r.json()["booking"]["id"]
    return booking


def test_ubah_jam_pesanan_terkonfirmasi_minta_oke_ulang(setup, tclient, tapp, tg, clock, conn):
    from conftest import flush
    (client, csrf), driver, _ = setup
    booking = _confirmed(setup)
    post_update(tclient, message_update("/oke"))
    assert _status(conn, booking) == "active"
    url = f"/api/admin/bookings/{booking}"
    assert client.patch(url, json={"notes": "baru"}, headers=hdr(csrf)).status_code == 200
    assert _status(conn, booking) == "active"  # catatan tidak mengubah status
    flush(tapp)
    r = client.patch(url, json={"start_time": "15:00"}, headers=hdr(csrf))
    assert r.status_code == 200 and r.json()["booking"]["status"] == "menunggu_konfirmasi"
    assert conn.execute("SELECT ack_at FROM booking WHERE id = ?", (booking,)).fetchone()[0] is None
    flush(tapp)
    private = tg.to(DRIVER_CHAT)[-1]["text"]
    assert "Mohon Konfirmasi" in private and "/oke" in private
    clock.advance(minutes=5)
    flush(tapp)
    assert "Pengingat" in tg.to(DRIVER_CHAT)[-1]["text"]


def test_ganti_driver_pesanan_sedang_jalan_ditolak(setup, clock, conn):
    (client, csrf), driver, division_id = setup
    booking = _confirmed(setup, start_time="10:00", end_time="12:00")
    conn.execute("UPDATE booking SET status = 'active' WHERE id = ?", (booking,))
    other = make_driver((client, csrf), name="Cici", command_alias="cici")
    r = client.patch(f"/api/admin/bookings/{booking}", json={"driver_id": other["id"]}, headers=hdr(csrf))
    assert r.status_code == 409 and r.json()["error"]["code"] == "driver_change_running"
    assert client.patch(f"/api/admin/bookings/{booking}", json={"end_time": "13:00"}, headers=hdr(csrf)).json()["booking"]["status"] == "berjalan"


def test_dashboard_memuat_nama_kontak_grab_dan_pembuat_memuat_peran(setup, tclient, conn):
    (client, csrf), driver, _ = setup
    conn.execute("UPDATE admin SET is_grab_contact = 1, contact_telegram = 'abc' WHERE id = 1")
    name = conn.execute("SELECT display_name FROM admin WHERE id = 1").fetchone()[0]
    assert tclient.get("/api/public/dashboard").json()["grab_contact"] == {"display_name": name}
    booking = _confirmed(setup)
    assert client.get(f"/api/admin/bookings/{booking}").json()["created_by"]["role"] == "admin"
    conn.execute("UPDATE admin SET is_grab_contact = 0")
    assert tclient.get("/api/public/dashboard", params={"date": "2026-11-24"}).json()["grab_contact"] is None


def test_oke_lewat_balasan_pesan_lama_setelah_jadwal_diubah_ditolak(setup, tclient, tapp, tg, clock, conn):
    from conftest import flush
    (client, csrf), driver, _ = setup
    booking = _confirmed(setup)
    flush(tapp)
    old = tg.to(DRIVER_CHAT)[-1]["message_id"]
    post_update(tclient, message_update("/oke", reply_to=old))
    assert _status(conn, booking) == "active"
    clock.advance(minutes=1)
    client.patch(f"/api/admin/bookings/{booking}", json={"start_time": "15:00"}, headers=hdr(csrf))
    flush(tapp)
    assert _status(conn, booking) == "pending"
    post_update(tclient, message_update("/oke", reply_to=old))
    assert tg.sent[-1]["text"] == messages.OKE_STALE and _status(conn, booking) == "pending"
    new = [m for m in tg.to(DRIVER_CHAT) if "Mohon Konfirmasi" in m["text"]][-1]["message_id"]
    post_update(tclient, message_update("/oke", reply_to=new))
    assert _status(conn, booking) == "active"


def test_tolak_dan_cancel_tanpa_balasan_mengabaikan_pesanan_lewat(setup, tclient, tg, clock, conn):
    booking = _confirmed(setup)
    clock.advance(hours=7)
    post_update(tclient, message_update("/tolak tidak bisa"))
    assert tg.sent[-1]["text"] == messages.TOLAK_NONE and _status(conn, booking) == "pending"
    post_update(tclient, message_update("/cancel tidak bisa"))
    assert tg.sent[-1]["text"] == messages.CANCEL_NONE and _status(conn, booking) == "pending"


@pytest.mark.parametrize("code", ["network", "server_error"])
def test_outbox_mengulang_galat_sementara_maksimal_3_kali(setup, tapp, tg, clock, conn, code):
    from conftest import DRIVER_CHAT, flush
    _confirmed(setup)
    tg.fail[DRIVER_CHAT] = TelegramError(code)
    for expected in (1, 2):
        flush(tapp)
        row = conn.execute("SELECT status, attempts FROM telegram_message WHERE chat_id = ?", (DRIVER_CHAT,)).fetchone()
        assert (row["status"], row["attempts"]) == ("pending", expected)
        flush(tapp)  # masih dalam jeda: tidak dicoba lagi
        assert conn.execute("SELECT attempts FROM telegram_message WHERE chat_id = ?", (DRIVER_CHAT,)).fetchone()[0] == expected
        clock.advance(seconds=61)
    flush(tapp)
    row = conn.execute("SELECT status, attempts, error_code, sent_at FROM telegram_message WHERE chat_id = ?", (DRIVER_CHAT,)).fetchone()
    assert (row["status"], row["attempts"], row["error_code"], row["sent_at"]) == ("failed", 3, code, None)


def test_outbox_berhasil_pada_percobaan_ulang(setup, tapp, tg, clock, conn):
    from conftest import DRIVER_CHAT, flush
    _confirmed(setup)
    tg.fail[DRIVER_CHAT] = TelegramError("network")
    flush(tapp)
    tg.fail.clear()
    clock.advance(seconds=61)
    flush(tapp)
    row = conn.execute("SELECT status, attempts FROM telegram_message WHERE chat_id = ?", (DRIVER_CHAT,)).fetchone()
    assert (row["status"], row["attempts"]) == ("sent", 2)


def test_pesan_selesai_memakai_jam_selesai_sebenarnya(setup, tclient, tapp, tg, clock, conn):
    from conftest import DRIVER_CHAT, flush
    (client, csrf), _, _ = setup
    booking = _confirmed(setup, start_time="10:00", end_time="16:00")
    post_update(tclient, message_update("/oke"))
    clock.advance(minutes=15)  # 10:15 WIB
    assert client.post(f"/api/admin/bookings/{booking}/complete", headers=hdr(csrf)).status_code == 200
    flush(tapp)
    text = [m["text"] for m in tg.to(DRIVER_CHAT) if "Pesanan Selesai" in m["text"]][-1]
    assert "Jam: 10:00 - 10:15" in text


def test_kartu_dashboard_memuat_bookable_tanpa_membocorkan_tautan(setup, tclient, conn):
    (client, csrf), driver, _ = setup
    other = make_driver((client, csrf), name="Dedi", command_alias="dedi")  # belum tertaut
    cards = {c["driver"]["id"]: c for c in tclient.get("/api/public/dashboard").json()["drivers"]}
    assert cards[driver["id"]]["bookable"] is True and cards[other["id"]]["bookable"] is False
    assert "linked" not in str(cards[other["id"]])
    conn.execute("UPDATE driver SET is_on_leave = 1 WHERE id = ?", (driver["id"],))
    cards = {c["driver"]["id"]: c for c in tclient.get("/api/public/dashboard", params={"date": "2026-11-24"}).json()["drivers"]}
    assert cards[driver["id"]]["bookable"] is False


def test_ubah_catatan_kirim_pesanan_diubah_dan_tidak_membuat_pesan_lama_basi(setup, tclient, tapp, tg, clock, conn):
    from conftest import flush
    (client, csrf), _, _ = setup
    booking = _confirmed(setup)
    flush(tapp)
    ask = tg.to(DRIVER_CHAT)[-1]["message_id"]
    clock.advance(minutes=1)
    r = client.patch(f"/api/admin/bookings/{booking}", json={"notes": "bawa berkas", "destination": "Kantor"}, headers=hdr(csrf))
    assert r.status_code == 200 and r.json()["booking"]["status"] == "menunggu_konfirmasi"
    flush(tapp)
    private = tg.to(DRIVER_CHAT)[-1]["text"]
    assert private.startswith("<b>Pesanan Diubah</b>") and "/oke" not in private and "Mohon Konfirmasi" not in private
    assert [m["text"] for m in tg.to(GROUP_ID) if "Diubah" in m["text"]][-1].startswith("<b>Pesanan Diubah</b>")
    post_update(tclient, message_update("/oke", reply_to=ask))  # penawaran jadwal lama masih berlaku
    assert _status(conn, booking) == "active"


def test_ubah_jam_pesanan_menunggu_membuat_penawaran_lama_basi(setup, tclient, tapp, tg, clock, conn):
    from conftest import flush
    (client, csrf), _, _ = setup
    booking = _confirmed(setup)
    flush(tapp)
    ask = tg.to(DRIVER_CHAT)[-1]["message_id"]
    clock.advance(minutes=1)
    client.patch(f"/api/admin/bookings/{booking}", json={"start_time": "15:00"}, headers=hdr(csrf))
    flush(tapp)
    assert tg.to(DRIVER_CHAT)[-1]["text"].startswith("<b>Jadwal Diubah, Mohon Konfirmasi</b>")
    post_update(tclient, message_update("/oke", reply_to=ask))
    assert tg.sent[-1]["text"] == messages.OKE_STALE and _status(conn, booking) == "pending"
