import threading

import pytest

from app import bookings, migrate
from app.audit import Actor
from app.db import connect
from conftest import booking_body, hdr, link_driver, make_driver


def option(session, kind, division_id, name):
    client, csrf = session
    response = client.post(
        f"/api/admin/destination-options/{kind}",
        json={"division_id": division_id, "name": name}, headers=hdr(csrf),
    )
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_catalog_is_scoped_to_division_and_location_name_is_authoritative(session, conn, division_id):
    client, csrf = session
    other = conn.execute("INSERT INTO division (name) VALUES ('Lain')").lastrowid
    category = option(session, "category", division_id, "Kreden")
    location = option(session, "location", division_id, "RS Hermina")
    option(session, "category", other, "Kreden")
    assert [r["name"] for r in client.get(
        "/api/admin/destination-options/category", params={"division_id": division_id}
    ).json()["items"]] == ["Kreden", "Umum"]
    again = client.post(
        "/api/admin/destination-options/category",
        json={"division_id": division_id, "name": "kreden"}, headers=hdr(csrf),
    )
    assert again.status_code == 409 and again.json()["error"]["code"] == "destination_option_exists"  # F8; pegawai tetap idempoten
    assert client.post(
        "/api/admin/destination-options/category",
        json={"division_id": division_id, "name": "   "}, headers=hdr(csrf),
    ).status_code == 422
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    body = booking_body(driver["id"], division_id, category_id=category, location_id=location, destination="Palsu")
    created = client.post("/api/admin/bookings", json=body, headers=hdr(csrf))
    assert created.status_code == 201 and created.json()["booking"]["destination"] == "RS Hermina"
    other_category = option(session, "category", other, "Lain")
    cross = client.post("/api/admin/bookings", json={**body, "category_id": other_category}, headers=hdr(csrf))
    assert cross.status_code == 422 and cross.json()["error"]["code"] == "destination_option_invalid"


def test_weekly_category_limit_counts_only_accepted_weekdays(session, conn, clock, notifier, division_id):
    client, csrf = session
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    category = option(session, "category", division_id, "Kreden")
    other_category = option(session, "category", division_id, "Rapat")
    second_division = conn.execute("INSERT INTO division (name) VALUES ('Divisi B')").lastrowid
    second_category = option(session, "category", second_division, "Kreden")
    second_employee = conn.execute("INSERT INTO admin (email, npp, password_hash, display_name, role, division_id, created_at) "
                                   "VALUES ('other@example.test', 'OTHER-1', 'h', 'Lain', 'employee', ?, 'x')", (second_division,)).lastrowid

    def make(day, cat=category, div=division_id, start="14:00", end="15:00"):
        payload = booking_body(
                driver["id"], div, start_date=day, end_date=day, category_id=cat,
                start_time=start, end_time=end
            )
        if div == second_division:
            payload["requester_employee_id"] = second_employee
        response = client.post("/api/admin/bookings", json=payload, headers=hdr(csrf))
        assert response.status_code == 201, response.text
        booking_id = response.json()["booking"]["id"]
        return booking_id

    pending = make("2026-11-25")
    # Data lama: dua pending bertentangan (sekarang ditolak saat dipesan, PRD 19.1), diperiksa lagi saat /oke.
    second_pending = make("2026-11-26", cat=other_category)
    conn.execute("UPDATE booking SET category_id = ? WHERE id = ?", (category, second_pending))
    bookings.confirm(conn, Actor.driver(driver["id"], "Driver"), clock(), notifier, pending, driver["id"])
    with pytest.raises(Exception, match="weekly_category_limit"):
        bookings.confirm(conn, Actor.driver(driver["id"], "Driver"), clock(), notifier, second_pending, driver["id"])
    assert conn.execute("SELECT status FROM booking WHERE id = ?", (second_pending,)).fetchone()[0] == "pending"
    blocked = client.post(
        "/api/admin/bookings", json=booking_body(
            driver["id"], division_id, start_date="2026-11-27", end_date="2026-11-27", category_id=category,
        ), headers=hdr(csrf),
    )
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "weekly_category_limit"
    make("2026-11-26", cat=other_category, start="16:00", end="17:00")
    make("2026-11-26", cat=second_category, div=second_division, start="17:00", end="18:00")
    make("2026-11-28")
    make("2026-11-30")
    client.post(f"/api/admin/bookings/{pending}/cancel", headers=hdr(csrf))
    bookings.confirm(conn, Actor.driver(driver["id"], "Driver"), clock(), notifier, second_pending, driver["id"])


def test_catalog_migration_rollback_preserves_options(conn):
    assert migrate.down(conn, steps=11) == [21, 20, 19, 18, 17, 16, 15, 14, 13, 12, 11]
    division = conn.execute("INSERT INTO division (name) VALUES ('Uji')").lastrowid
    conn.execute("INSERT INTO destination_category (division_id, name) VALUES (?, 'Kreden')", (division,))
    with pytest.raises(Exception, match="down_ditolak_katalog_tujuan_terpakai"):
        migrate.down(conn)
    assert migrate.current_version(conn) == 10
    conn.execute("DELETE FROM destination_category")
    assert migrate.down(conn) == [10]


def test_admin_manages_options_without_changing_booking_history(session, conn, division_id):
    client, csrf = session
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    category = option(session, "category", division_id, "Urusan")
    location = option(session, "location", division_id, "Tempat Lama")
    response = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(
        driver["id"], division_id, category_id=category, location_id=location))
    assert response.status_code == 201
    booking_id = response.json()["booking"]["id"]
    changed = client.patch(f"/api/admin/destination-options/location/{location}", headers=hdr(csrf),
                           json={"name": "Tempat Baru", "is_active": False})
    assert changed.status_code == 200 and not changed.json()["is_active"]
    assert all(item["id"] != location for item in client.get("/api/admin/destination-options/location",
                                                              params={"division_id": division_id}).json()["items"])
    edited = client.patch(f"/api/admin/bookings/{booking_id}", headers=hdr(csrf), json={"notes": "Tetap"})
    assert edited.status_code == 200 and edited.json()["booking"]["destination"] == "Tempat Lama"
    denied = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(
        driver["id"], division_id, category_id=category, location_id=location, start_time="17:00", end_time="18:00"))
    assert denied.status_code == 422 and denied.json()["error"]["code"] == "destination_option_invalid"
    conn.execute("UPDATE booking SET requester_employee_id = NULL WHERE id = ?", (booking_id,))
    with pytest.raises(Exception, match="down_ditolak_pilihan_nonaktif"):
        migrate.down(conn, steps=10)


def test_concurrent_confirm_accepts_only_one_category(session, settings, conn, clock, notifier, division_id):
    client, csrf = session
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    category = option(session, "category", division_id, "Kreden")
    other = option(session, "category", division_id, "Rapat")
    ids = []
    for day, chosen in (("2026-11-25", category), ("2026-11-26", other)):
        response = client.post(
            "/api/admin/bookings", json=booking_body(
                driver["id"], division_id, start_date=day, end_date=day, category_id=chosen,
            ), headers=hdr(csrf),
        )
        assert response.status_code == 201
        ids.append(response.json()["booking"]["id"])
    conn.execute("UPDATE booking SET category_id = ?", (category,))  # data lama: dua pending bertentangan
    barrier = threading.Barrier(2)
    results = []

    def confirm(booking_id):
        c = connect(settings.db_path)
        try:
            barrier.wait()
            try:
                bookings.confirm(c, Actor.driver(driver["id"], "Driver"), clock(), notifier, booking_id, driver["id"])
                results.append("accepted")
            except Exception as exc:
                results.append(str(exc))
        finally:
            c.close()

    threads = [threading.Thread(target=confirm, args=(booking_id,)) for booking_id in ids]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    assert sorted(results) == ["accepted", "weekly_category_limit"]
    assert [r[0] for r in conn.execute("SELECT status FROM booking ORDER BY id")].count("active") == 1


def test_completed_booking_still_counts_and_active_edit_is_checked(session, conn, division_id):
    client, csrf = session
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    category = option(session, "category", division_id, "Kreden")
    other = option(session, "category", division_id, "Rapat")
    ids = []
    for day, cat in (("2026-11-25", category), ("2026-11-26", other)):
        response = client.post(
            "/api/admin/bookings", json=booking_body(
                driver["id"], division_id, start_date=day, end_date=day, category_id=cat,
            ), headers=hdr(csrf),
        )
        assert response.status_code == 201
        ids.append(response.json()["booking"]["id"])
    conn.execute("UPDATE booking SET status = 'completed' WHERE id = ?", (ids[0],))
    conn.execute("UPDATE booking SET status = 'active' WHERE id = ?", (ids[1],))
    changed = client.patch(f"/api/admin/bookings/{ids[1]}", json={"category_id": category}, headers=hdr(csrf))
    assert changed.status_code == 409 and changed.json()["error"]["code"] == "weekly_category_limit"
    assert conn.execute("SELECT category_id FROM booking WHERE id = ?", (ids[1],)).fetchone()[0] == other


def test_admin_kategori_nama_sama_ditolak_409_setelah_trim_dan_beda_huruf(session, division_id):
    client, csrf = session
    hdrs, division = hdr(csrf), division_id
    assert client.post("/api/admin/destination-options/category", json={"division_id": division, "name": "Bandara"},
                       headers=hdrs).status_code == 201
    for name in ("Bandara", "  Bandara  ", "BANDARA"):
        r = client.post("/api/admin/destination-options/category", json={"division_id": division, "name": name}, headers=hdrs)
        assert r.status_code == 409 and r.json()["error"]["code"] == "destination_option_exists"


def test_pegawai_kategori_nama_sama_idempoten_trim_dan_beda_huruf(session, conn, division_id):
    from app import destination_catalog
    first, created = destination_catalog.create_category_once(conn, division_id, "Bandara")
    assert created is True
    for name in ("bandara", "  BANDARA ", "Bandara"):
        again, created = destination_catalog.create_category_once(conn, division_id, name)
        assert created is False and again["id"] == first["id"]
