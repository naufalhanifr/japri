import pytest
from fastapi.testclient import TestClient
from io import BytesIO
from openpyxl import Workbook, load_workbook

from app import migrate
from conftest import booking_body, hdr, link_driver, make_driver


def test_manual_employee_password_change_and_role_guards(session, conn, division_id):
    admin_client, admin_csrf = session
    driver = make_driver(session)
    employee = TestClient(admin_client.app, base_url="https://testserver")
    created = admin_client.post(
        "/api/admin/employees", headers=hdr(admin_csrf), json={
            "npp": "  MAYA-1 ", "display_name": "Maya", "division_id": division_id,
            "temporary_password": "sementara-aman-1234",
        },
    )
    assert created.status_code == 201
    assert created.json() == {"id": 3, "npp": "MAYA-1", "display_name": "Maya",
                              "division_id": division_id, "must_change_password": True}
    assert "sementara-aman-1234" not in str(created.json())
    unauthenticated = employee.get("/api/employee/drivers")
    assert unauthenticated.status_code == 401 and unauthenticated.headers["cache-control"] == "no-store"
    assert admin_client.get("/api/employee/drivers").status_code == 403
    assert employee.post("/api/admin/login", json={"email": "maya-1",
                                                       "password": "sementara-aman-1234"}).status_code == 401
    logged_in = employee.post("/api/employee/login", json={"identifier": "maya-1",
                                                            "password": "sementara-aman-1234"})
    assert logged_in.status_code == 200 and logged_in.json()["employee"]["must_change_password"] is True
    csrf = logged_in.json()["csrf_token"]
    assert employee.get("/api/admin/drivers").status_code == 403
    blocked = employee.get("/api/employee/drivers")
    assert blocked.status_code == 403 and blocked.json()["error"]["code"] == "password_change_required"
    assert employee.post("/api/employee/change-password", json={"current_password": "sementara-aman-1234",
                                                               "new_password": "sandi-baru-aman-1234"}).status_code == 403
    changed = employee.post("/api/employee/change-password", headers=hdr(csrf), json={
        "current_password": "sementara-aman-1234", "new_password": "sandi-baru-aman-1234",
    })
    assert changed.status_code == 204
    assert employee.get("/api/employee/me").status_code == 401
    assert employee.post("/api/employee/login", json={"identifier": "maya-1",
                                                          "password": "sementara-aman-1234"}).status_code == 401
    logged_in = employee.post("/api/employee/login", json={"identifier": "maya-1",
                                                            "password": "sandi-baru-aman-1234"})
    assert logged_in.status_code == 200 and logged_in.json()["employee"]["must_change_password"] is False
    phones = employee.get("/api/employee/drivers")
    assert phones.status_code == 200 and "phone" not in phones.json()["items"][0]
    assert phones.headers["cache-control"] == "no-store"
    assert "phone" not in str(employee.get("/api/public/drivers").json())


def test_employee_creation_validates_division_and_duplicate_npp(session, division_id):
    client, csrf = session
    body = {"npp": "MAYA-1", "display_name": "Maya", "division_id": division_id,
            "temporary_password": "sementara-aman-1234"}
    assert client.post("/api/admin/employees", headers=hdr(csrf), json=body).status_code == 201
    duplicate = client.post("/api/admin/employees", headers=hdr(csrf), json=body)
    assert duplicate.status_code == 409 and duplicate.json()["error"]["code"] == "npp_exists"
    invalid = client.post("/api/admin/employees", headers=hdr(csrf), json={**body, "division_id": 999})
    assert invalid.status_code == 422


def test_employee_migration_down_blocks_account_loss(conn, division_id):
    conn.execute("INSERT INTO admin (email, npp, password_hash, display_name, role, division_id, created_at) "
                 "VALUES ('e@x.test', 'LEGACY-' || (SELECT coalesce(max(id),0)+1 FROM admin), 'h', 'E', 'employee', ?, 'x')", (division_id,))
    assert migrate.down(conn, steps=10) == [21, 20, 19, 18, 17, 16, 15, 14, 13, 12]
    with pytest.raises(Exception, match="down_ditolak_akun_pegawai_tersimpan"):
        migrate.down(conn)
    assert migrate.current_version(conn) == 11


def test_employee_booking_ownership_and_division_scoping(session, conn, division_id):
    admin, admin_csrf = session
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    other_division = conn.execute("INSERT INTO division (name) VALUES ('Lain')").lastrowid
    for npp, div in (("MAYA-1", division_id), ("BIMA-1", other_division)):
        created = admin.post("/api/admin/employees", headers=hdr(admin_csrf), json={
            "npp": npp, "display_name": npp.split("-")[0].title(), "division_id": div,
            "temporary_password": "sementara-aman-1234",
        })
        assert created.status_code == 201, created.text
    category = admin.post("/api/admin/destination-options/category", headers=hdr(admin_csrf),
                          json={"division_id": division_id, "name": "Kreden"}).json()["id"]
    maya = TestClient(admin.app, base_url="https://testserver")
    bima = TestClient(admin.app, base_url="https://testserver")
    for client, npp in ((maya, "MAYA-1"), (bima, "BIMA-1")):
        login = client.post("/api/employee/login", json={"identifier": npp, "password": "sementara-aman-1234"})
        assert login.status_code == 200
        changed = client.post("/api/employee/change-password", headers=hdr(login.json()["csrf_token"]), json={
            "current_password": "sementara-aman-1234", "new_password": "sandi-baru-aman-1234",
        })
        assert changed.status_code == 204
        relogin = client.post("/api/employee/login", json={"identifier": npp, "password": "sandi-baru-aman-1234"})
        assert relogin.status_code == 200
        client.csrf = relogin.json()["csrf_token"]
    assert maya.get("/api/employee/destination-options/category").json()["items"][0]["id"] == category
    assert bima.get("/api/employee/destination-options/category").json()["items"] == []
    body = booking_body(driver["id"], division_id, category_id=category)
    for field in ("requester_name", "division_id", "requester_employee_id"):
        body.pop(field)
    created = maya.post("/api/employee/bookings", headers=hdr(maya.csrf), json=body)
    assert created.status_code == 201, created.text
    booked = created.json()["booking"]
    assert booked["requester_name"] == "Maya" and booked["division_id"] == division_id
    assert booked["requester_employee_id"] == 3
    booking_id = booked["id"]
    employee_detail = bima.get(f"/api/employee/bookings/{booking_id}")
    assert employee_detail.status_code == 404 and employee_detail.headers["cache-control"] == "no-store"
    employee_list = bima.get("/api/employee/bookings")
    assert employee_list.json()["total"] == 0 and employee_list.headers["cache-control"] == "no-store"
    assert admin.get(f"/api/admin/bookings/{booking_id}").headers["cache-control"] == "no-store"
    assert admin.get("/api/admin/bookings").headers["cache-control"] == "no-store"
    assert bima.patch(f"/api/employee/bookings/{booking_id}", headers=hdr(bima.csrf),
                      json={"notes": "lain"}).status_code == 404
    assert bima.post(f"/api/employee/bookings/{booking_id}/cancel", headers=hdr(bima.csrf)).status_code == 404
    assert bima.post(f"/api/employee/bookings/{booking_id}/complete", headers=hdr(bima.csrf)).status_code == 404
    assert maya.patch(f"/api/employee/bookings/{booking_id}", headers=hdr(maya.csrf),
                      json={"notes": "Milik sendiri"}).status_code == 200
    assert maya.post(f"/api/employee/bookings/{booking_id}/cancel", headers=hdr(maya.csrf)).status_code == 200
    assert maya.get(f"/api/employee/bookings/{booking_id}").json()["status"] == "dibatalkan"
    item = {key: body[key] for key in ("driver_id", "destination", "category_id", "schedule_type", "start_time", "end_time")}
    batch = maya.post("/api/employee/bookings/batch", headers=hdr(maya.csrf), json={"items": [{**item, "date": "2026-12-01"}]})
    assert batch.status_code == 201, batch.text
    assert batch.json()["items"][0]["booking"]["requester_employee_id"] == 3
    assert maya.post("/api/employee/bookings/batch", headers=hdr(maya.csrf),
                     json={"requester_employee_id": 4, "items": [{**item, "date": "2026-12-08"}]}).status_code == 422
    body.update(start_date="2026-11-24", end_date="2026-11-24", start_time="09:00", end_time="11:00")
    running =maya.post("/api/employee/bookings", headers=hdr(maya.csrf), json=body)
    assert running.status_code == 201
    running_id = running.json()["booking"]["id"]
    conn.execute("UPDATE booking SET status = 'active', start_at = '2026-11-23T01:00:00Z', end_at = '2026-11-23T04:00:00Z' "
                 "WHERE id = ?", (running_id,))
    assert bima.post(f"/api/employee/bookings/{running_id}/complete", headers=hdr(bima.csrf)).status_code == 404
    done = maya.post(f"/api/employee/bookings/{running_id}/complete", headers=hdr(maya.csrf))
    assert done.status_code == 200 and done.json()["status"] == "selesai"


def test_admin_booking_requires_employee_and_uses_employee_division(session, conn, division_id):
    client, csrf = session
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    body = booking_body(driver["id"], division_id, requester_name="Palsu")
    body["division_id"] = 999
    response = client.post("/api/admin/bookings", headers=hdr(csrf), json=body)
    assert response.status_code == 201
    assert response.json()["booking"]["requester_name"] == "Maya"
    assert response.json()["booking"]["division_id"] == division_id
    body.pop("requester_employee_id")
    assert client.post("/api/admin/bookings", headers=hdr(csrf), json=body).status_code == 422
    body["requester_employee_id"] = division_id.employee_id
    body.pop("category_id")
    assert client.post("/api/admin/bookings", headers=hdr(csrf), json=body).status_code == 422


def test_employee_booking_migration_down_preserves_requester(conn, division_id):
    conn.execute("INSERT INTO admin (email, npp, password_hash, display_name, role, division_id, created_at) "
                 "VALUES ('e@x.test', 'LEGACY-' || (SELECT coalesce(max(id),0)+1 FROM admin), 'h', 'E', 'employee', ?, 'x')", (division_id,))
    employee_id = conn.execute("SELECT id FROM admin WHERE email = 'e@x.test'").fetchone()[0]
    assert "requester_employee_id" in [r[1] for r in conn.execute("PRAGMA table_info(booking)")]
    driver_id = conn.execute(
        "INSERT INTO driver (name, phone, vehicle_type, vehicle_plate, command_alias, created_at, updated_at) "
        "VALUES ('D', '0812', 'T', 'B 1', 'd', 'x', 'x')"
    ).lastrowid
    conn.execute("INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, "
                 "start_at, status, created_by_admin_id, created_at, updated_at, requester_employee_id) "
                 "VALUES (?, 'E', ?, 'Tujuan', 'per_jam', '2026-12-03T00:00:00Z', 'pending', ?, 'x', 'x', ?)",
                 (driver_id, division_id, employee_id, employee_id))
    with pytest.raises(Exception, match="down_ditolak_pemesan_pegawai_tersimpan"):
        migrate.down(conn, steps=10)
    assert migrate.current_version(conn) == 12


def _xlsx(*rows):
    workbook = Workbook()
    sheet = workbook.active
    sheet.append(("npp", "nama", "divisi", "kata sandi sementara"))
    for row in rows:
        sheet.append(row)
    output = BytesIO()
    workbook.save(output)
    return output.getvalue()


def test_employee_import_is_atomic_and_hides_password(session, conn, division_id):
    client, csrf = session
    template = client.get("/api/admin/employees/import-template")
    assert template.status_code == 200 and template.content.startswith(b"PK")
    sheet = load_workbook(BytesIO(template.content), read_only=True).active
    assert tuple(cell.value for cell in sheet[1]) == ("npp", "nama", "divisi", "kata sandi sementara")
    password = "sementara-rahasia-1234"
    bad = client.post("/api/admin/employees/import", headers=hdr(csrf), content=_xlsx(
        ("MAYA-1", "Maya", "Operasional", password),
        ("maya-1", "Maya Dua", "Operasional", password),
    ))
    assert bad.status_code == 422 and bad.json()["error"]["details"][0]["row"] == 3
    assert password not in bad.text
    assert conn.execute("SELECT COUNT(*) FROM admin WHERE npp = 'MAYA-1'").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM audit_log WHERE entity_type = 'account'").fetchone()[0] == 0
    good = client.post("/api/admin/employees/import", headers=hdr(csrf), content=_xlsx(
        ("MAYA-1", "Maya", "Operasional", password),
        ("BIMA-1", "Bima", "Operasional", "sementara-lain-1234"),
    ))
    assert good.status_code == 200 and good.json() == {"created": 2}
    assert password not in good.text
    rows = conn.execute("SELECT password_hash, must_change_password FROM admin WHERE npp IN ('MAYA-1', 'BIMA-1')").fetchall()
    assert len(rows) == 2 and all(password not in row["password_hash"] and row["must_change_password"] for row in rows)
    audit_rows = conn.execute("SELECT actor_admin_id, entity_id, action, after_json FROM audit_log "
                              "WHERE entity_type = 'account' ORDER BY id").fetchall()
    assert len(audit_rows) == 2 and all(row["actor_admin_id"] == 1 and row["action"] == "create"
                                        and password not in row["after_json"] for row in audit_rows)
    conflict = client.post("/api/admin/employees/import", headers=hdr(csrf), content=_xlsx(
        ("BARU-1", "Baru", "Operasional", password),
        ("MAYA-1", "Maya", "Operasional", password),
    ))
    assert conflict.status_code == 422 and conflict.json()["error"]["details"][0]["row"] == 3
    assert conn.execute("SELECT COUNT(*) FROM admin WHERE npp = 'BARU-1'").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM audit_log WHERE entity_type = 'account'").fetchone()[0] == 2


def test_employee_password_minimum_is_eight(session, division_id):
    admin, csrf = session
    body = {"npp": "MAYA-1", "display_name": "Maya", "division_id": division_id}
    assert admin.post("/api/admin/employees", headers=hdr(csrf),
                      json={**body, "temporary_password": "tujuh77"}).status_code == 422
    assert admin.post("/api/admin/employees", headers=hdr(csrf),
                      json={**body, "temporary_password": "delapan8"}).status_code == 201
    employee = TestClient(admin.app, base_url="https://testserver")
    login = employee.post("/api/employee/login", json={"identifier": "maya-1", "password": "delapan8"})
    assert login.status_code == 200
    token = hdr(login.json()["csrf_token"])
    assert employee.post("/api/employee/change-password", headers=token, json={
        "current_password": "delapan8", "new_password": "tujuh77"}).status_code == 422
    assert employee.post("/api/employee/change-password", headers=token, json={
        "current_password": "delapan8", "new_password": "sembilan9"}).status_code == 204


def test_employee_cannot_book_unlinked_driver_and_list_shows_linked(session, conn, division_id):
    admin, csrf = session
    linked = make_driver(session, name="Tertaut", vehicle_plate="B 1 L")
    unlinked = make_driver(session, name="Belum", vehicle_plate="B 2 U")
    link_driver(conn, linked["id"])
    admin.post("/api/admin/employees", headers=hdr(csrf), json={
        "npp": "MAYA-1", "display_name": "Maya", "division_id": division_id, "temporary_password": "delapan8"})
    category = admin.post("/api/admin/destination-options/category", headers=hdr(csrf),
                          json={"division_id": division_id, "name": "Kreden"}).json()["id"]
    maya = TestClient(admin.app, base_url="https://testserver")
    login = maya.post("/api/employee/login", json={"identifier": "maya-1", "password": "delapan8"})
    token = hdr(login.json()["csrf_token"])
    maya.post("/api/employee/change-password", headers=token, json={
        "current_password": "delapan8", "new_password": "sandi-baru-aman-1234"})
    token = hdr(maya.post("/api/employee/login", json={
        "identifier": "maya-1", "password": "sandi-baru-aman-1234"}).json()["csrf_token"])
    flags = {i["name"]: i["linked"] for i in maya.get("/api/employee/drivers").json()["items"]}
    assert flags == {"Tertaut": True, "Belum": False}

    def body(driver_id):
        b = booking_body(driver_id, division_id, category_id=category)
        for field in ("requester_name", "division_id", "requester_employee_id"):
            b.pop(field)
        return b

    rejected = maya.post("/api/employee/bookings", headers=token, json=body(unlinked["id"]))
    assert rejected.status_code == 422 and rejected.json()["error"]["code"] == "driver_not_linked"
    assert conn.execute("SELECT COUNT(*) FROM booking").fetchone()[0] == 0
    created = maya.post("/api/employee/bookings", headers=token, json=body(linked["id"]))
    assert created.status_code == 201, created.text
    swap = maya.patch(f"/api/employee/bookings/{created.json()['booking']['id']}", headers=token,
                      json={"driver_id": unlinked["id"]})
    assert swap.status_code == 422 and swap.json()["error"]["code"] == "driver_not_linked"


def _ready_employee(admin, csrf, division_id, npp="MAYA-1"):
    admin.post("/api/admin/employees", headers=hdr(csrf), json={
        "npp": npp, "display_name": "Maya", "division_id": division_id, "temporary_password": "delapan8"})
    client = TestClient(admin.app, base_url="https://testserver")
    token = hdr(client.post("/api/employee/login", json={"identifier": npp, "password": "delapan8"}).json()["csrf_token"])
    client.post("/api/employee/change-password", headers=token, json={
        "current_password": "delapan8", "new_password": "sandi-baru-aman-1234"})
    token = hdr(client.post("/api/employee/login", json={
        "identifier": npp, "password": "sandi-baru-aman-1234"}).json()["csrf_token"])
    return client, token


def test_employee_creates_category_in_own_division_only(session, conn, division_id):
    admin, csrf = session
    other = conn.execute("INSERT INTO division (name) VALUES ('Lain')").lastrowid
    maya, token = _ready_employee(admin, csrf, division_id)
    path = "/api/employee/destination-options/category"
    created = maya.post(path, headers=token, json={"name": "  Kreden "})
    assert created.status_code == 201 and created.json()["name"] == "Kreden"
    assert created.json()["division_id"] == division_id
    again = maya.post(path, headers=token, json={"name": "KREDEN"})
    assert again.status_code == 200 and again.json()["id"] == created.json()["id"]
    assert maya.post(path, headers=token, json={"name": " "}).status_code == 422
    assert maya.post(path, headers=token, json={"name": "x" * 101}).status_code == 422
    assert maya.post(path, headers=token, json={"name": "A", "division_id": other}).status_code == 422
    assert maya.post(path, json={"name": "Tanpa csrf"}).status_code == 403
    assert maya.get("/api/employee/work-hours", params={"date": "2026-11-27"}).json()["end"] == "17:00"
    assert "Kreden" in [i["name"] for i in maya.get(path).json()["items"]]
    other_row = conn.execute("INSERT INTO destination_category (division_id, name) VALUES (?, 'Rahasia')", (other,))
    assert "Rahasia" not in str(maya.get(path).json())
    assert admin.post("/api/admin/destination-options/category", headers=hdr(csrf),
                      json={"division_id": division_id, "name": " KREDEN "}).status_code == 409
    assert other_row.lastrowid


def test_driver_chat_redirect_hides_number_everywhere(session, conn, division_id):
    admin, csrf = session
    driver = make_driver(session)
    maya, _ = _ready_employee(admin, csrf, division_id)
    anonymous = TestClient(admin.app, base_url="https://testserver")
    for client in (admin, maya):
        prefix = "/api/admin" if client is admin else "/api/employee"
        r = client.get(f"{prefix}/drivers/{driver['id']}/chat", follow_redirects=False)
        assert r.status_code == 302 and r.headers["location"] == "https://wa.me/6281234567890"
        assert r.headers["cache-control"] == "no-store" and "6281234567890" not in r.text
        assert client.get(f"{prefix}/drivers/999/chat", follow_redirects=False).status_code == 404
    assert anonymous.get(f"/api/admin/drivers/{driver['id']}/chat", follow_redirects=False).status_code == 401
    assert anonymous.get(f"/api/employee/drivers/{driver['id']}/chat", follow_redirects=False).status_code == 401
    assert maya.get(f"/api/admin/drivers/{driver['id']}/chat", follow_redirects=False).status_code == 403
    assert admin.get(f"/api/employee/drivers/{driver['id']}/chat", follow_redirects=False).status_code == 403
    for body in (admin.get("/api/admin/drivers").text, admin.get(f"/api/admin/drivers/{driver['id']}").text,
                 maya.get("/api/employee/drivers").text):
        assert "phone" not in body and "081234567890" not in body


def test_employee_list_order_desc_for_jadwal_hari_ini(session, conn, division_id):
    admin, csrf = session
    driver = make_driver(session)
    link_driver(conn, driver["id"])
    client, token = _ready_employee(admin, csrf, division_id)
    category = admin.post("/api/admin/destination-options/category", headers=hdr(csrf),
                          json={"division_id": division_id, "name": "Kreden"}).json()["id"]
    ids = []
    for hour in (11, 13, 15):
        body = booking_body(driver["id"], division_id, category_id=category,
                            start_time=f"{hour:02}:00", end_time=f"{hour + 1:02}:00")
        for field in ("requester_name", "division_id", "requester_employee_id"):
            body.pop(field)
        created = client.post("/api/employee/bookings", headers=token, json=body)
        assert created.status_code == 201, created.text
        ids.append(created.json()["booking"]["id"])
    day = {"from": "2026-11-23", "to": "2026-11-23"}
    asc = client.get("/api/employee/bookings", params=day).json()
    desc = client.get("/api/employee/bookings", params={**day, "order": "desc"}).json()
    assert [i["id"] for i in asc["items"]] == ids and [i["id"] for i in desc["items"]] == ids[::-1]
    assert client.get("/api/employee/bookings", params={"order": "naik"}).status_code == 422
