"""Temuan QA 2026-12-12 (JAPRI-192, JAPRI-193)."""
from conftest import hdr, make_booking, make_driver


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
