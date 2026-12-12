"""Temuan QA 2026-12-12 (JAPRI-192, JAPRI-193)."""
import pytest

from app import bookings, messages
from app.audit import Actor
from app.errors import AppError
from app.notifier import NullNotifier
from conftest import booking_body, group_update, hdr, make_booking, make_driver, message_update, post_update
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
