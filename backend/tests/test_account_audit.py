import json
from datetime import datetime, timezone

import pytest
from fastapi.testclient import TestClient

from app import audit, migrate
from app.audit import Actor
from app.db import connect, transaction
from conftest import EMAIL, PASSWORD, hdr


TEMP = "sementara-aman-1234"
NEW = "sandi-baru-aman-1234"


def account_events(conn):
    return conn.execute("SELECT * FROM audit_log WHERE entity_type = 'account' ORDER BY id").fetchall()


def assert_no_credentials(rows):
    for row in rows:
        payload = " ".join(str(row[key] or "") for key in ("before_json", "after_json", "changed_fields"))
        assert TEMP not in payload and NEW not in payload and "$argon2id$" not in payload
        assert "password" not in payload.lower() and "hash" not in payload.lower()


def test_admin_account_actions_have_actor_target_time_and_safe_payload(session, conn, division_id):
    admin, csrf = session
    created = admin.post("/api/admin/employees", headers=hdr(csrf), json={
        "npp": "MAYA-1", "display_name": "Maya", "division_id": division_id, "temporary_password": TEMP})
    assert created.status_code == 201
    employee_id = created.json()["id"]
    assert admin.patch(f"/api/admin/employees/{employee_id}", headers=hdr(csrf),
                       json={"display_name": "Maya Baru", "is_active": False}).status_code == 200
    assert admin.post(f"/api/admin/employees/{employee_id}/reset-password", headers=hdr(csrf),
                      json={"temporary_password": NEW}).status_code == 204
    assert admin.delete(f"/api/admin/employees/{employee_id}", headers=hdr(csrf)).status_code == 204
    rows = account_events(conn)
    assert [row["action"] for row in rows] == ["create", "update", "reset_password", "delete"]
    assert all((row["actor_type"], row["actor_admin_id"], row["entity_id"], row["occurred_at"]) ==
               ("admin", 1, employee_id, "2026-11-23T03:00:00Z") for row in rows)
    assert json.loads(rows[1]["changed_fields"]) == ["display_name", "is_active"]
    assert rows[2]["before_json"] is None and rows[2]["after_json"] is None
    assert_no_credentials(rows)


def test_self_profile_and_password_events_identify_employee_and_admin(session, conn, division_id):
    admin, csrf = session
    created = admin.post("/api/admin/employees", headers=hdr(csrf), json={
        "npp": "MAYA-1", "display_name": "Maya", "division_id": division_id, "temporary_password": TEMP})
    employee_id = created.json()["id"]
    employee = TestClient(admin.app, base_url="https://testserver")
    login = employee.post("/api/login", json={"identifier": "MAYA-1", "password": TEMP})
    assert employee.post("/api/employee/change-password", headers=hdr(login.json()["csrf_token"]),
                         json={"current_password": TEMP, "new_password": NEW}).status_code == 204
    ready = employee.post("/api/login", json={"identifier": "MAYA-1", "password": NEW})
    assert employee.patch("/api/employee/profile", headers=hdr(ready.json()["csrf_token"]),
                          json={"npp": "MAYA-2", "display_name": "Maya Baru"}).status_code == 200
    assert admin.patch("/api/admin/profile", headers=hdr(csrf),
                       json={"email": "baru@example.test", "display_name": "Admin Baru"}).status_code == 200
    assert admin.post("/api/admin/change-password", headers=hdr(csrf),
                      json={"current_password": PASSWORD, "new_password": NEW}).status_code == 204
    rows = account_events(conn)
    assert [(row["actor_type"], row["actor_admin_id"], row["entity_id"], row["action"]) for row in rows] == [
        ("admin", 1, employee_id, "create"),
        ("employee", employee_id, employee_id, "change_password"),
        ("employee", employee_id, employee_id, "update"),
        ("admin", 1, 1, "update"),
        ("admin", 1, 1, "change_password"),
    ]
    assert json.loads(rows[2]["changed_fields"]) == ["display_name", "npp"]
    assert json.loads(rows[3]["changed_fields"]) == ["display_name", "email"]
    assert_no_credentials(rows)


@pytest.mark.parametrize("field", ["npp", "display_name", "division_id", "is_active"])
def test_admin_employee_patch_rejects_explicit_null(session, conn, division_id, field):
    admin, csrf = session
    before = len(account_events(conn))
    response = admin.patch(f"/api/admin/employees/{division_id.employee_id}", headers=hdr(csrf), json={field: None})
    assert response.status_code == 422 and len(account_events(conn)) == before


@pytest.mark.parametrize("field", ["email", "display_name"])
def test_admin_profile_patch_rejects_explicit_null(session, conn, field):
    admin, csrf = session
    response = admin.patch("/api/admin/profile", headers=hdr(csrf), json={field: None})
    assert response.status_code == 422 and account_events(conn) == []


@pytest.mark.parametrize("field", ["npp", "display_name"])
def test_employee_profile_patch_rejects_explicit_null(session, conn, division_id, field):
    admin, csrf = session
    admin.post("/api/admin/employees", headers=hdr(csrf), json={
        "npp": "MAYA-1", "display_name": "Maya", "division_id": division_id, "temporary_password": TEMP})
    employee = TestClient(admin.app, base_url="https://testserver")
    login = employee.post("/api/login", json={"identifier": "MAYA-1", "password": TEMP})
    employee.post("/api/employee/change-password", headers=hdr(login.json()["csrf_token"]),
                  json={"current_password": TEMP, "new_password": NEW})
    ready = employee.post("/api/login", json={"identifier": "MAYA-1", "password": NEW})
    before = len(account_events(conn))
    response = employee.patch("/api/employee/profile", headers=hdr(ready.json()["csrf_token"]), json={field: None})
    assert response.status_code == 422 and len(account_events(conn)) == before


def test_account_audit_migration_preserves_old_rows_and_rejects_loss(tmp_path):
    conn = connect(str(tmp_path / "audit.db"))
    migrate.up(conn, target=13)
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at) "
                 "VALUES ('admin@example.test', 'hash', 'Admin', 'x')")
    now = datetime(2026, 12, 6, tzinfo=timezone.utc)
    with transaction(conn):
        audit.write(conn, actor=Actor.admin(1, "Admin"), entity_type="driver", entity_id=1,
                    action="create", now=now,
                    after={"name": "Driver"})
    old_row = tuple(conn.execute("SELECT * FROM audit_log").fetchone())
    assert migrate.up(conn, target=14) == [14]
    assert tuple(conn.execute("SELECT * FROM audit_log").fetchone()) == old_row
    assert conn.execute("PRAGMA foreign_key_check").fetchall() == []
    assert conn.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
    assert migrate.down(conn) == [14]
    assert tuple(conn.execute("SELECT * FROM audit_log").fetchone()) == old_row
    assert migrate.up(conn, target=14) == [14]
    with transaction(conn):
        audit.write(conn, actor=Actor.admin(1, "Admin"), entity_type="account", entity_id=1,
                    action="reset_password", now=now,
                    fields=[])
    with pytest.raises(Exception, match="down_ditolak_audit_akun_tersimpan"):
        migrate.down(conn)
    assert migrate.current_version(conn) == 14
