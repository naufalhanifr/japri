import pytest
from fastapi.testclient import TestClient

from app import migrate, security
from app.db import connect
from conftest import EMAIL, PASSWORD, booking_body, hdr, link_driver, make_driver


TEMP = "sementara-aman-1234"
NEW = "sandi-baru-aman-1234"


def create_employee(session, division_id, npp="MAYA-1"):
    client, csrf = session
    response = client.post("/api/admin/employees", headers=hdr(csrf), json={
        "npp": npp, "display_name": "Maya", "division_id": division_id, "temporary_password": TEMP,
    })
    assert response.status_code == 201, response.text
    return response.json()["id"]


def test_unified_login_uses_admin_email_or_employee_npp(session, conn, division_id):
    admin, _ = session
    create_employee(session, division_id)
    admin_login = TestClient(admin.app, base_url="https://testserver").post(
        "/api/login", json={"identifier": EMAIL.upper(), "password": PASSWORD})
    assert admin_login.status_code == 200
    assert admin_login.json()["role"] == "admin" and admin_login.headers["cache-control"] == "no-store"
    employee = TestClient(admin.app, base_url="https://testserver")
    logged_in = employee.post("/api/login", json={"identifier": "maya-1", "password": TEMP})
    assert logged_in.status_code == 200 and logged_in.json()["role"] == "employee"
    assert logged_in.json()["account"]["npp"] == "MAYA-1"
    assert "email" not in logged_in.json()["account"] and logged_in.headers["cache-control"] == "no-store"
    internal_email = conn.execute("SELECT email FROM admin WHERE npp = 'MAYA-1'").fetchone()[0]
    wrong_email = employee.post("/api/login", json={"identifier": internal_email, "password": TEMP})
    wrong_password = employee.post("/api/login", json={"identifier": "MAYA-1", "password": "wrong"})
    assert wrong_email.status_code == wrong_password.status_code == 401
    assert wrong_email.json()["error"] == wrong_password.json()["error"]


def test_admin_employee_lifecycle_preserves_booking_history(session, conn, division_id):
    admin, csrf = session
    employee_id = create_employee(session, division_id)
    duplicate = admin.post("/api/admin/employees", headers=hdr(csrf), json={
        "npp": "maya-1", "display_name": "Lain", "division_id": division_id, "temporary_password": TEMP})
    assert duplicate.status_code == 409 and duplicate.json()["error"]["code"] == "npp_exists"
    invalid = admin.patch(f"/api/admin/employees/{employee_id}", headers=hdr(csrf), json={"npp": "BAD_1"})
    assert invalid.status_code == 422
    changed = admin.patch(f"/api/admin/employees/{employee_id}", headers=hdr(csrf),
                          json={"npp": "MAYA-2", "display_name": "Maya Baru"})
    assert changed.status_code == 200 and changed.json()["npp"] == "MAYA-2"
    assert "email" not in str(admin.get("/api/admin/employees").json())
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    payload = booking_body(driver["id"], division_id, category_id=division_id.category_id)
    payload["requester_employee_id"] = employee_id
    booking = admin.post("/api/admin/bookings", headers=hdr(csrf), json=payload)
    assert booking.status_code == 201, booking.text
    booking_id = booking.json()["booking"]["id"]
    reset = admin.post(f"/api/admin/employees/{employee_id}/reset-password", headers=hdr(csrf),
                       json={"temporary_password": NEW})
    assert reset.status_code == 204 and NEW not in reset.text
    employee = TestClient(admin.app, base_url="https://testserver")
    assert employee.post("/api/login", json={"identifier": "MAYA-2", "password": TEMP}).status_code == 401
    assert employee.post("/api/login", json={"identifier": "MAYA-2", "password": NEW}).status_code == 200
    assert admin.patch(f"/api/admin/employees/{employee_id}", headers=hdr(csrf),
                       json={"is_active": False}).status_code == 200
    assert employee.get("/api/employee/me").status_code == 401
    assert admin.delete(f"/api/admin/employees/{employee_id}", headers=hdr(csrf)).status_code == 204
    assert all(row["id"] != employee_id for row in admin.get("/api/admin/employees").json()["items"])
    historical = admin.get(f"/api/admin/bookings/{booking_id}")
    assert historical.status_code == 200 and historical.json()["requester_name"] == "Maya Baru"
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []


def test_profiles_change_only_allowed_fields_and_revoke_password_sessions(session, conn, division_id):
    admin, csrf = session
    create_employee(session, division_id)
    employee = TestClient(admin.app, base_url="https://testserver")
    login = employee.post("/api/login", json={"identifier": "MAYA-1", "password": TEMP})
    employee.post("/api/employee/change-password", headers=hdr(login.json()["csrf_token"]),
                  json={"current_password": TEMP, "new_password": NEW})
    ready = employee.post("/api/login", json={"identifier": "MAYA-1", "password": NEW})
    employee_csrf = ready.json()["csrf_token"]
    assert employee.patch("/api/employee/profile", headers=hdr(employee_csrf),
                          json={"division_id": 999}).status_code == 422
    assert employee.patch("/api/employee/profile", headers=hdr(employee_csrf),
                          json={"npp": "LEGACY-2"}).status_code == 409
    profile = employee.patch("/api/employee/profile", headers=hdr(employee_csrf),
                             json={"npp": "MAYA-9", "display_name": "Maya Baru"})
    assert profile.status_code == 200 and profile.json()["employee"]["npp"] == "MAYA-9"
    assert employee.post("/api/employee/change-password", headers=hdr(employee_csrf),
                         json={"current_password": "wrong", "new_password": TEMP}).status_code == 401
    assert employee.post("/api/employee/change-password", headers=hdr(employee_csrf),
                         json={"current_password": NEW, "new_password": TEMP}).status_code == 204
    assert employee.get("/api/employee/me").status_code == 401
    assert employee.post("/api/login", json={"identifier": "MAYA-9", "password": TEMP}).status_code == 200
    internal_email = conn.execute("SELECT email FROM admin WHERE npp = 'MAYA-9'").fetchone()[0]
    assert admin.patch("/api/admin/profile", headers=hdr(csrf),
                       json={"email": internal_email}).status_code == 409
    updated = admin.patch("/api/admin/profile", headers=hdr(csrf),
                          json={"email": "baru@example.test", "display_name": "Admin Baru"})
    assert updated.status_code == 200 and updated.json()["admin"]["email"] == "baru@example.test"
    assert admin.post("/api/admin/change-password", headers=hdr(csrf),
                      json={"current_password": "wrong", "new_password": NEW}).status_code == 401
    assert admin.post("/api/admin/change-password", headers=hdr(csrf),
                      json={"current_password": PASSWORD, "new_password": NEW}).status_code == 204
    assert admin.get("/api/admin/me").status_code == 401
    assert admin.post("/api/login", json={"identifier": "baru@example.test", "password": NEW}).status_code == 200


def test_category_delete_keeps_history(session, conn, division_id):
    admin, csrf = session
    employee_id = create_employee(session, division_id)
    category = admin.post("/api/admin/destination-options/category", headers=hdr(csrf),
                          json={"division_id": division_id, "name": "Rapat"}).json()["id"]
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    body = booking_body(driver["id"], division_id, category_id=category, destination="Lokasi bebas")
    body["requester_employee_id"] = employee_id
    created = admin.post("/api/admin/bookings", headers=hdr(csrf), json=body)
    assert created.status_code == 201 and created.json()["booking"]["destination"] == "Lokasi bebas"
    booking_id = created.json()["booking"]["id"]
    assert admin.delete(f"/api/admin/destination-options/category/{category}", headers=hdr(csrf)).status_code == 204
    choices = admin.get("/api/admin/destination-options/category", params={"division_id": division_id}).json()["items"]
    assert all(item["id"] != category for item in choices)
    full = admin.get("/api/admin/destination-options/category", params={"division_id": division_id,
                                                                          "include_inactive": True}).json()["items"]
    assert any(item["id"] == category and not item["is_active"] for item in full)
    assert admin.get(f"/api/admin/bookings/{booking_id}").json()["category_id"] == category
    blocked = admin.post("/api/admin/bookings", headers=hdr(csrf), json={**body, "start_time": "17:00",
                                                                        "end_time": "18:00"})
    assert blocked.status_code == 422 and blocked.json()["error"]["code"] == "destination_option_invalid"
    reactivated = admin.patch(f"/api/admin/destination-options/category/{category}", headers=hdr(csrf),
                              json={"is_active": True})
    assert reactivated.status_code == 200 and reactivated.json()["is_active"]
    employee = TestClient(admin.app, base_url="https://testserver")
    login = employee.post("/api/login", json={"identifier": "MAYA-1", "password": TEMP})
    assert employee.post("/api/employee/destination-options/category", headers=hdr(login.json()["csrf_token"]),
                         json={"name": "Baru"}).status_code == 403


def test_npp_migration_preserves_old_rows_and_guards_rollback(tmp_path):
    conn = connect(str(tmp_path / "legacy.db"))
    migrate.up(conn, target=12)
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at) "
                 "VALUES ('admin@example.test', 'hash', 'Admin', 'x')")
    division_id = conn.execute("INSERT INTO division (name) VALUES ('Uji')").lastrowid
    employee_id = conn.execute("INSERT INTO admin (email, password_hash, display_name, role, division_id, created_at) "
                               "VALUES ('lama@example.test', 'hash', 'Lama', 'employee', ?, 'x')", (division_id,)).lastrowid
    driver_id = conn.execute("INSERT INTO driver (name, phone, vehicle_type, vehicle_plate, command_alias, created_at, updated_at) "
                             "VALUES ('D', '0812', 'T', 'B 1', 'd', 'x', 'x')").lastrowid
    conn.execute("INSERT INTO booking (driver_id, requester_name, requester_employee_id, division_id, destination, schedule_type, "
                 "start_at, status, created_by_admin_id, created_at, updated_at) VALUES (?, 'Lama', ?, ?, 'Kantor', 'per_jam', "
                 "'2026-12-01T00:00:00Z', 'pending', 1, 'x', 'x')", (driver_id, employee_id, division_id))
    old_booking = tuple(conn.execute("SELECT * FROM booking").fetchone())
    assert migrate.up(conn, target=13) == [13]
    assert conn.execute("SELECT npp FROM admin WHERE id = ?", (employee_id,)).fetchone()[0] == f"LEGACY-{employee_id}"
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    assert migrate.down(conn) == [13]
    assert tuple(conn.execute("SELECT * FROM booking").fetchone()) == old_booking
    assert migrate.up(conn, target=13) == [13]
    conn.execute("UPDATE admin SET npp = 'RESMI-1' WHERE id = ?", (employee_id,))
    with pytest.raises(Exception, match="UNIQUE"):
        conn.execute("INSERT INTO admin (email, npp, password_hash, display_name, role, division_id, created_at) "
                     "VALUES ('lain@example.test', 'resmi-1', 'hash', 'Lain', 'employee', ?, 'x')", (division_id,))
    with pytest.raises(Exception, match="CHECK"):
        conn.execute("UPDATE admin SET npp = 'BAD_1' WHERE id = ?", (employee_id,))
    with pytest.raises(Exception, match="down_ditolak_npp_resmi_terisi"):
        migrate.down(conn)
    assert migrate.current_version(conn) == 13


def test_password_hanya_spasi_ditolak_di_buat_dan_reset(session, conn, division_id):
    client, csrf = session
    blank = " " * 10
    r = client.post("/api/admin/employees", headers=hdr(csrf), json={
        "npp": "MAYA-9", "display_name": "Maya", "division_id": division_id, "temporary_password": blank})
    assert r.status_code == 422 and r.json()["error"]["code"] == "password_invalid"
    employee_id = create_employee(session, division_id)
    r = client.post(f"/api/admin/employees/{employee_id}/reset-password", headers=hdr(csrf),
                    json={"temporary_password": blank})
    assert r.status_code == 422 and r.json()["error"]["code"] == "password_invalid"
    with pytest.raises(ValueError):  # satu validator dipakai admin, pegawai, dan driver
        security.validate_new_password(blank)


def test_me_pegawai_wajib_ganti_sandi_200_dengan_flag_dan_endpoint_lain_terkunci(session, division_id, tapp):
    create_employee(session, division_id)
    with TestClient(tapp, base_url="https://testserver") as maya:
        login = maya.post("/api/login", json={"identifier": "MAYA-1", "password": TEMP})
        assert login.status_code == 200
        me = maya.get("/api/employee/me")
        assert me.status_code == 200 and me.json()["employee"]["must_change_password"] is True
        locked = maya.get("/api/employee/destination-options/category")
        assert (locked.status_code, locked.json()["error"]["code"]) == (403, "password_change_required")
