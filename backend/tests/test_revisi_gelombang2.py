"""PRD 17 (gelombang 2, JAPRI-161): jam per hari pesanan lintas hari (S4), superadmin (S8), migrasi 0017."""

from datetime import datetime, timezone

import pytest

from app import auth, migrate
from app.db import connect
from conftest import EMAIL, booking_body, hdr
from test_admin_bot import ADMIN_CHAT, bot, link_admin, setup  # noqa: F401


def slots(*dates, start="08:00", end="10:00"):
    return [{"date": d, "start_time": start, "end_time": end} for d in dates]


def post_booking(setup, body):
    client, csrf = setup[0]
    return client.post("/api/admin/bookings", headers=hdr(csrf), json=body)


def reason(r):
    return r.json()["error"]["details"][0]["reason"]


def test_jam_per_hari_hanya_menempati_jam_yang_dipilih(setup):
    driver, division_id = setup[1], setup[2]
    multi = booking_body(driver["id"], division_id, start_date="2026-12-14", end_date="2026-12-16", start_time=None,
                         end_time=None, day_slots=slots("2026-12-14", "2026-12-15", "2026-12-16"))
    r = post_booking(setup, multi)
    assert r.status_code == 201, r.text
    shown = [{"date": d["date"], "start": d["start"], "end": d["end"]} for d in r.json()["booking"]["day_slots"]]
    assert shown == [{"date": d["date"], "start": d["start_time"], "end": d["end_time"]}
                     for d in slots("2026-12-14", "2026-12-15", "2026-12-16")]

    free_hour = post_booking(setup, booking_body(driver["id"], division_id, start_date="2026-12-15",
                                                   end_date="2026-12-15", start_time="14:00", end_time="16:00"))
    assert free_hour.status_code == 201, free_hour.text

    clash = post_booking(setup, booking_body(driver["id"], division_id, start_date="2026-12-15",
                                               end_date="2026-12-15", start_time="09:00", end_time="11:00"))
    assert clash.status_code == 409 and clash.json()["error"]["code"] == "booking_overlap"


@pytest.mark.parametrize("case, expected", [
    ("per_jam_tanpa_jam_per_hari", "day_slots_required"),
    ("jam_per_hari_kurang_satu_tanggal", "day_slots_invalid"),
    ("jam_di_tingkat_atas_lintas_hari", "time_per_day"),
    ("jam_per_hari_satu_hari", "day_slots_not_allowed"),
    ("full_day_dengan_jam_per_hari", "full_day_time_fixed"),
    ("jam_per_hari_selesai_sebelum_mulai", "invalid_range"),
    ("lebih_dari_366_hari", "range_too_long"),
])
def test_validasi_jam_per_hari(setup, case, expected):
    driver, division_id = setup[1], setup[2]
    multi = dict(start_date="2026-12-14", end_date="2026-12-16", start_time=None, end_time=None)
    bodies = {
        "per_jam_tanpa_jam_per_hari": booking_body(driver["id"], division_id, **multi),
        "jam_per_hari_kurang_satu_tanggal": booking_body(driver["id"], division_id, **multi,
                                                         day_slots=slots("2026-12-14", "2026-12-15")),
        "jam_di_tingkat_atas_lintas_hari": booking_body(driver["id"], division_id, **multi,
                                                        day_slots=slots("2026-12-14", "2026-12-15", "2026-12-16")) | {
            "start_time": "08:00"},
        "jam_per_hari_satu_hari": booking_body(driver["id"], division_id, start_date="2026-12-14", end_date="2026-12-14",
                                               start_time=None, end_time=None, day_slots=slots("2026-12-14")),
        "full_day_dengan_jam_per_hari": booking_body(driver["id"], division_id, **multi, schedule_type="full_day",
                                                     day_slots=slots("2026-12-14", "2026-12-15", "2026-12-16")),
        "jam_per_hari_selesai_sebelum_mulai": booking_body(
            driver["id"], division_id, **multi, day_slots=slots("2026-12-14", "2026-12-15", "2026-12-16")) | {
            "day_slots": slots("2026-12-14", "2026-12-15", "2026-12-16")[:2] + [
                {"date": "2026-12-16", "start_time": "10:00", "end_time": "08:00"}]},
        "lebih_dari_366_hari": booking_body(driver["id"], division_id, start_date="2026-01-01", end_date="2027-01-05",
                                            schedule_type="full_day", start_time=None, end_time=None),
    }
    r = post_booking(setup, bodies[case])
    assert r.status_code == 422, r.text
    assert reason(r) == expected, r.text


def test_hanya_superadmin_bisa_mengelola_admin(session, conn, admin_id):
    client, csrf = session
    assert client.get("/api/admin/admins").status_code == 403

    auth.set_superadmin(conn, EMAIL)
    listed = client.get("/api/admin/admins")
    assert listed.status_code == 200
    assert [item["is_self"] for item in listed.json()["items"] if item["id"] == admin_id] == [True]

    created = client.post("/api/admin/admins", headers=hdr(csrf), json={"email": "baru@example.test", "display_name": "Baru"})
    assert created.status_code == 201, created.text
    temporary = created.json()["temporary_password"]
    assert temporary and temporary not in str(list(conn.execute("SELECT * FROM audit_log")))
    other = created.json()["admin"]["id"]

    assert client.post("/api/admin/admins", headers=hdr(csrf),
                       json={"email": "baru@example.test", "display_name": "Lagi"}).status_code == 409
    assert client.patch(f"/api/admin/admins/{admin_id}", headers=hdr(csrf), json={"is_active": False}).json()[
        "error"]["code"] == "self_deactivate"
    promoted = client.patch(f"/api/admin/admins/{other}", headers=hdr(csrf), json={"is_superadmin": True})
    assert promoted.status_code == 200 and promoted.json()["is_superadmin"] is True

    reset = client.post(f"/api/admin/admins/{other}/reset-password", headers=hdr(csrf),
                        json={"temporary_password": "sandi-reset-123"})
    assert reset.status_code == 204
    assert conn.execute("SELECT must_change_password FROM admin WHERE id = ?", (other,)).fetchone()[0] == 1


def test_set_superadmin_tanpa_sandi_dan_akun_tak_dikenal(conn, admin_id):
    with pytest.raises(ValueError):
        auth.set_superadmin(conn, "tidak-ada@example.test")
    auth.set_superadmin(conn, EMAIL)
    assert conn.execute("SELECT is_superadmin FROM admin WHERE id = ?", (admin_id,)).fetchone()[0] == 1


def test_migration_0017_up_down_up_and_guard(tmp_path):
    conn = connect(str(tmp_path / "m.db"))
    migrate.up(conn, target=16)
    assert migrate.up(conn, target=17) == [17]
    assert "is_superadmin" in [r[1] for r in conn.execute("PRAGMA table_info(admin)")]
    conn.execute("PRAGMA foreign_keys = OFF")  # baris segmen sengaja tanpa pesanan induk, hanya untuk menguji penjaga
    conn.execute("INSERT INTO booking_segment (booking_id, start_at, end_at) VALUES (999, "
                 "'2026-12-14T01:00:00Z', '2026-12-14T02:00:00Z')")
    with pytest.raises(Exception, match="down_ditolak_jam_per_hari_terpakai"):
        migrate.down(conn)  # head 17: tabel segmen masih terisi
    conn.execute("DELETE FROM booking_segment")
    assert migrate.down(conn) == [17]
    assert "booking_segment" not in [r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type = 'table'")]
    assert "is_superadmin" not in [r[1] for r in conn.execute("PRAGMA table_info(admin)")]
    assert migrate.up(conn) == [17, 18]
    assert migrate.current_version(conn) == 18


def test_migration_0018_menolak_turun_saat_jam_selesai_kosong_tersimpan(tmp_path):
    conn = connect(str(tmp_path / "m.db"))
    migrate.up(conn)
    conn.execute("PRAGMA foreign_keys = OFF")
    conn.execute("INSERT INTO booking_segment (booking_id, start_at, end_at) VALUES (999, '2026-12-14T01:00:00Z', NULL)")
    with pytest.raises(Exception, match="down_ditolak_jam_selesai_kosong"):
        migrate.down(conn)
    conn.execute("DELETE FROM booking_segment")
    assert migrate.down(conn) == [18]
    assert migrate.up(conn) == [18]


def test_pesan_membuka_tautan_dan_booking_tetap_diterima(setup, tclient, tg, conn):
    link_admin(conn)
    bot(tclient, "/pesan")
    [reply] = tg.to(ADMIN_CHAT)
    assert "form pesanan" in reply["text"] or "tautan" in reply["text"].lower()
    bot(tclient, "/booking")
    assert len(tg.to(ADMIN_CHAT)) == 2


def test_sandi_sementara_menolak_aksi_sampai_diganti(session, conn, admin_id):
    client, csrf = session
    auth.set_superadmin(conn, EMAIL)
    created = client.post("/api/admin/admins", headers=hdr(csrf), json={"email": "baru@example.test", "display_name": "Baru"})
    temporary = created.json()["temporary_password"]

    newcomer = type(client)(client.app, base_url="https://testserver")
    login = newcomer.post("/api/admin/login", json={"email": "baru@example.test", "password": temporary})
    assert login.status_code == 200
    csrf_new = login.json()["csrf_token"]
    assert newcomer.get("/api/admin/bookings").json()["error"]["code"] == "password_change_required"
    assert newcomer.get("/api/admin/me").status_code == 200
    changed = newcomer.post("/api/admin/change-password", headers=hdr(csrf_new),
                            json={"current_password": temporary, "new_password": "sandi-baru-456"})
    assert changed.status_code == 204
    assert newcomer.get("/api/admin/bookings").status_code == 401  # ganti sandi mengakhiri sesi lama
    again = type(client)(client.app, base_url="https://testserver")
    assert again.post("/api/admin/login", json={"email": "baru@example.test", "password": "sandi-baru-456"}).status_code == 200
    assert again.get("/api/admin/bookings").status_code == 200


def test_pesanan_lama_tanpa_day_slots_diterima_bila_jadwal_sama(setup, conn):
    client, csrf = setup[0]
    driver, division_id = setup[1], setup[2]
    made = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(
        driver["id"], division_id, start_date="2026-12-14", end_date="2026-12-16", start_time=None, end_time=None,
        day_slots=slots("2026-12-14", "2026-12-15", "2026-12-16")))
    assert made.status_code == 201, made.text
    booking_id = made.json()["booking"]["id"]
    conn.execute("DELETE FROM booking_segment WHERE booking_id = ?", (booking_id,))  # simulasi data lama tanpa segmen

    same = client.patch(f"/api/admin/bookings/{booking_id}", headers=hdr(csrf),
                        json={"end_date": "2026-12-16", "destination": "Baru"})
    assert same.status_code == 200, same.text
    assert same.json()["booking"]["destination"] == "Baru"
    assert conn.execute("SELECT COUNT(*) FROM booking_segment WHERE booking_id = ?", (booking_id,)).fetchone()[0] == 0

    moved = client.patch(f"/api/admin/bookings/{booking_id}", headers=hdr(csrf), json={"end_date": "2026-12-17"})
    assert moved.status_code == 422 and moved.json()["error"]["details"][0]["reason"] == "day_slots_required"


def test_riwayat_menerima_day_slots_dan_simpan_tanpa_ubah_jadwal(setup, conn):
    client, csrf = setup[0]
    driver, division_id = setup[1], setup[2]
    body = booking_body(driver["id"], division_id, start_date="2026-10-31", end_date="2026-11-02", start_time=None,
                        end_time=None, day_slots=slots("2026-10-31", "2026-11-01", "2026-11-02"), status="selesai")
    made = client.post("/api/admin/history", headers=hdr(csrf), json=body)
    assert made.status_code == 201, made.text
    booking_id = made.json()["id"]
    completed_at = made.json()["completed_at"]

    resend = client.patch(f"/api/admin/history/{booking_id}", headers=hdr(csrf),
                          json={"end_date": "2026-11-02", "day_slots": slots("2026-10-31", "2026-11-01", "2026-11-02")})
    assert resend.status_code == 200 and resend.json()["completed_at"] == completed_at
    assert conn.execute("SELECT COUNT(*) FROM booking_segment WHERE booking_id = ?", (booking_id,)).fetchone()[0] == 3

    longer = client.patch(f"/api/admin/history/{booking_id}", headers=hdr(csrf), json={
        "end_date": "2026-11-03", "day_slots": slots("2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03")})
    assert longer.status_code == 200, longer.text
    assert longer.json()["end_at"] == "2026-11-03T10:00:00+07:00"


def test_jadwal_publik_memuat_segmen_hari(setup, conn):
    client, csrf = setup[0]
    driver, division_id = setup[1], setup[2]
    made = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(
        driver["id"], division_id, start_date="2026-12-14", end_date="2026-12-16", start_time=None, end_time=None,
        day_slots=slots("2026-12-14", "2026-12-15", "2026-12-16")))
    assert made.status_code == 201, made.text
    conn.execute("UPDATE booking SET status = 'active' WHERE id = ?", (made.json()["booking"]["id"],))
    body = client.get("/api/public/schedule", params={"from": "2026-12-14", "to": "2026-12-16"}).json()
    [item] = body["items"]
    assert [(seg["start_at"][:10], seg["end_at"][11:16]) for seg in item["segments"]] == [
        ("2026-12-14", "10:00"), ("2026-12-15", "10:00"), ("2026-12-16", "10:00")]


def card(body, driver_id):
    return next(c for c in body["drivers"] if c["driver"]["id"] == driver_id)


def test_kartu_driver_di_luar_jam_segmen_tidak_terpakai(setup, conn, clock):
    client, csrf = setup[0]
    driver, division_id = setup[1], setup[2]
    made = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(
        driver["id"], division_id, start_date="2026-12-14", end_date="2026-12-16", start_time=None, end_time=None,
        day_slots=slots("2026-12-14", "2026-12-15", "2026-12-16")))
    assert made.status_code == 201, made.text
    booking_id = made.json()["booking"]["id"]
    conn.execute("UPDATE booking SET status = 'active' WHERE id = ?", (booking_id,))

    clock.value = datetime(2026, 12, 15, 2, 0, 0, tzinfo=timezone.utc)  # 09:00 WIB, di dalam jam segmen
    inside = card(client.get("/api/public/dashboard", params={"date": "2026-12-15"}).json(), driver["id"])
    assert inside["state"] == "sedang_jalan" and inside["current"]["id"] == booking_id

    clock.value = datetime(2026, 12, 15, 5, 0, 0, tzinfo=timezone.utc)  # 12:00 WIB, di luar jam segmen
    gap = card(client.get("/api/public/dashboard", params={"date": "2026-12-15"}).json(), driver["id"])
    assert gap["state"] == "standby" and gap["current"] is None and gap["running_count"] == 0
    assert gap["next"]["id"] == booking_id  # segmen berikutnya tetap terlihat sebagai jadwal


def test_divisi_terhapus_hilang_dari_daftar_dan_dihidupkan_lagi(setup, conn):
    client, csrf = setup[0]
    driver, division = setup[1], setup[2]
    division_id = int(division)
    booking = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(driver["id"], division))
    assert booking.status_code == 201, booking.text
    conn.execute("UPDATE admin SET is_active = 0 WHERE role = 'employee'")  # tinggal dipakai riwayat

    assert client.delete(f"/api/admin/divisions/{division_id}", headers=hdr(csrf)).json() == {"result": "deleted"}
    listed = client.get("/api/admin/divisions", params={"include_inactive": "true"}, headers=hdr(csrf)).json()["items"]
    assert division_id not in [item["id"] for item in listed]
    assert client.patch(f"/api/admin/divisions/{division_id}", headers=hdr(csrf), json={"name": "X"}).status_code == 404
    assert client.get(f"/api/admin/bookings/{booking.json()['booking']['id']}").status_code == 200  # riwayat tetap terbaca

    name = conn.execute("SELECT name FROM division WHERE id = ?", (division_id,)).fetchone()[0]
    revived = client.post("/api/admin/divisions", headers=hdr(csrf), json={"name": name.upper()})
    assert revived.status_code == 201 and revived.json()["id"] == division_id
    assert division_id in [item["id"] for item in client.get("/api/admin/divisions", headers=hdr(csrf)).json()["items"]]
