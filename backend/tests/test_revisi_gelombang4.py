"""PRD 19 (gelombang 4, JAPRI-169)."""

from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import auth, bookings, messages, migrate
from app.db import connect
from app.errors import AppError
from conftest import booking_body, hdr, link_driver, make_driver, message_update, post_update
from test_admin_bot import setup  # noqa: F401


TEMP, NEW = "sementara-aman-1234", "sandi-baru-aman-1234"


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
    assert last().index("24 Nov") < last().index("1 Des") and "Menunggu Konfirmasi" in last()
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


def make_login(setup, **fields):
    (client, csrf), driver, _ = setup
    return client.patch(f"/api/admin/drivers/{driver['id']}", headers=hdr(csrf), json=fields)


def sign_in(app, npp, password):
    client = TestClient(app, base_url="https://testserver")
    return client, client.post("/api/login", json={"identifier": npp, "password": password})


def test_login_driver(setup, conn, tapp):
    (admin, csrf), driver, division = setup
    assert code(make_login(setup, npp="DRV-01")) == (422, "driver_login_incomplete")
    saved = make_login(setup, npp="drv-01", temporary_password=TEMP)
    assert saved.status_code == 200 and saved.json()["has_login"] is True
    assert "DRV-01" not in saved.text.upper() and "DRV-01" not in admin.get("/api/admin/drivers").text.upper()
    assert not [r for r in conn.execute("SELECT * FROM audit_log") if "DRV-01" in str(tuple(r)).upper() or TEMP in str(tuple(r))]
    taken = admin.post("/api/admin/employees", headers=hdr(csrf), json={
        "npp": "DRV-01", "display_name": "X", "division_id": int(division), "temporary_password": TEMP})
    assert code(taken) == (409, "npp_exists")

    mine = post(setup).json()["booking"]["id"]
    other = make_driver(setup[0], name="Lain", vehicle_plate="B 8 Z")
    link_driver(conn, other["id"], chat_id=6009)
    theirs = admin.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(other["id"], division)).json()["booking"]["id"]

    client, r = sign_in(tapp, "DRV-01", TEMP)
    assert r.status_code == 200 and r.json()["role"] == "driver" and r.json()["account"]["must_change_password"]
    token = r.json()["csrf_token"]
    assert code(client.get("/api/driver/bookings")) == (403, "password_change_required")
    assert client.post("/api/driver/change-password", json={"current_password": TEMP, "new_password": NEW}).status_code == 403  # CSRF
    assert client.post("/api/driver/change-password", headers=hdr(token),
                       json={"current_password": TEMP, "new_password": NEW}).status_code == 204
    assert client.get("/api/driver/me").status_code == 401  # sesi dicabut setelah ganti sandi

    client, r = sign_in(tapp, "DRV-01", NEW)
    listed = client.get("/api/driver/bookings")
    assert [item["id"] for item in listed.json()["items"]] == [mine]
    assert client.get(f"/api/driver/bookings/{theirs}").status_code == 404
    phone = conn.execute("SELECT phone FROM driver WHERE id = ?", (driver["id"],)).fetchone()[0]
    everything = client.get("/api/driver/me").text + listed.text + client.get(f"/api/driver/bookings/{mine}").text + r.text
    assert phone not in everything and "DRV-01" not in everything.upper()
    for url in ("/api/admin/me", "/api/admin/bookings", "/api/employee/me", "/api/employee/bookings"):
        assert client.get(url).status_code == 401, url

    assert make_login(setup, is_active=False).status_code == 200
    assert client.get("/api/driver/me").status_code == 401
    assert sign_in(tapp, "DRV-01", NEW)[1].status_code == 401


def test_migrasi_0019_naik_dari_18_dan_turun_dijaga(tmp_path):
    conn = connect(str(tmp_path / "m.db"))
    migrate.up(conn, target=18)
    assert migrate.up(conn, target=19) == [19]
    assert migrate.down(conn) == [19] and migrate.up(conn, target=19) == [19]
    driver = conn.execute("INSERT INTO driver (name, phone, vehicle_type, vehicle_plate, command_alias, created_at, updated_at) "
                          "VALUES ('B', '081', 'Avanza', 'B 1', 'b', 'x', 'x')").lastrowid
    conn.execute("INSERT INTO driver_login (driver_id, npp, password_hash, updated_at) VALUES (?, 'DRV-9', 'h', 'x')", (driver,))
    with pytest.raises(Exception, match="down_ditolak_akun_driver"):
        migrate.down(conn)
    assert migrate.current_version(conn) == 19


def test_pending_mengunci_saat_pesan_tetapi_oke_pertama_data_lama_lolos(setup, tclient, tg, conn):
    first = post(setup, start_date="2026-12-14", end_date="2026-12-14").json()["booking"]["id"]
    blocked = post(setup, start_date="2026-12-15", end_date="2026-12-15")
    assert code(blocked) == (409, "weekly_category_limit")
    detail = blocked.json()["error"]["details"][0]
    assert (detail["booking_id"], detail["date"], detail["driver_name"]) == (first, "2026-12-14", setup[1]["name"])
    assert detail["category_name"] and set(detail) == {"field", "reason", "booking_id", "date", "driver_name", "category_name"}

    (client, csrf) = setup[0]
    assert client.post(f"/api/admin/bookings/{first}/cancel", headers=hdr(csrf)).status_code == 200  # membebaskan
    second = post(setup, start_date="2026-12-15", end_date="2026-12-15").json()["booking"]["id"]
    conn.execute("UPDATE booking SET status = 'pending', cancelled_at = NULL, cancelled_by = NULL WHERE id = ?", (first,))
    # Data lama: dua pending bertentangan. Ganti jam tetap boleh, /oke pertama lolos, yang kedua ditolak.
    assert client.patch(f"/api/admin/bookings/{second}", headers=hdr(csrf),
                        json={"start_time": "09:00", "end_time": "10:00"}).status_code == 200
    bookings_status = lambda i: conn.execute("SELECT status FROM booking WHERE id = ?", (i,)).fetchone()[0]
    for booking_id, expected in ((first, "active"), (second, "pending")):
        ask = conn.execute("SELECT id FROM telegram_message WHERE booking_id = ? AND to_group = 0 AND admin_id IS NULL "
                           "ORDER BY id DESC LIMIT 1", (booking_id,)).fetchone()[0]
        conn.execute("UPDATE telegram_message SET telegram_message_id = ?, status = 'sent' WHERE id = ?", (500 + booking_id, ask))
        assert post_update(tclient, message_update("/oke", reply_to=500 + booking_id)).status_code == 200
        assert bookings_status(booking_id) == expected
    assert tg.sent[-1]["text"] == messages.OKE_WEEKLY


def test_kontak_grab_dari_profil_admin(session, conn, admin_id, app):
    client, csrf = session

    def profile(**changes):
        return client.patch("/api/admin/profile", headers=hdr(csrf), json=changes)

    assert client.get("/api/admin/grab-contact").json() == {"configured": False, "display_name": None}
    assert code(profile(is_grab_contact=True)) == (422, "grab_contact_needs_link")
    for bad in ("abc", "https://evil.test/alvin_grab", "https://t.me/alvin_grab?x=1", "a b c d e"):
        assert code(profile(telegram_link=bad)) == (422, "telegram_link_invalid"), bad
    for good in ("alvin_grab", "@alvin_grab", "https://t.me/alvin_grab"):
        assert profile(telegram_link=good).json()["admin"]["telegram_link"] == "alvin_grab", good

    other = conn.execute("INSERT INTO admin (email, password_hash, display_name, role, contact_telegram, is_grab_contact, "
                         "created_at) VALUES ('b@example.test', 'h', 'B', 'admin', 'admin_lain', 1, 'x')").lastrowid
    assert profile(is_grab_contact=True).json()["admin"]["is_grab_contact"] is True
    assert conn.execute("SELECT is_grab_contact FROM admin WHERE id = ?", (other,)).fetchone()[0] == 0
    public = client.get("/api/admin/grab-contact")
    assert public.json()["configured"] is True and "alvin_grab" not in public.text
    r = client.get("/api/admin/grab-contact/chat", follow_redirects=False)
    assert (r.status_code, r.headers["location"], r.headers["cache-control"]) == (302, "https://t.me/alvin_grab", "no-store")

    anonymous = TestClient(app, base_url="https://testserver")
    for url in ("/api/admin/grab-contact/chat", "/api/employee/grab-contact", "/api/employee/grab-contact/chat"):
        assert anonymous.get(url, follow_redirects=False).status_code == 401

    conn.execute("UPDATE admin SET is_active = 0 WHERE id = ?", (admin_id,))
    assert auth.grab_contact(conn) is None  # admin nonaktif tidak dipakai
    conn.execute("UPDATE admin SET is_active = 1 WHERE id = ?", (admin_id,))
    cleared = profile(telegram_link="").json()["admin"]
    assert (cleared["telegram_link"], cleared["is_grab_contact"]) == (None, False)
    assert code(client.get("/api/admin/grab-contact/chat", follow_redirects=False)) == (404, "grab_contact_missing")


def test_migrasi_0020_hanya_menambah_dan_turun_dijaga(tmp_path):
    conn = connect(str(tmp_path / "m.db"))
    migrate.up(conn, target=19)
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at) VALUES ('a@example.test', 'h', 'A', 'x')")
    assert migrate.up(conn, target=20) == [20] and migrate.down(conn) == [20] and migrate.up(conn, target=20) == [20]
    conn.execute("UPDATE admin SET contact_telegram = 'alvin_grab'")
    with pytest.raises(Exception, match="down_ditolak_link_telegram"):
        migrate.down(conn)
    assert migrate.current_version(conn) == 20
