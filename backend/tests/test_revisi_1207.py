"""PRD 16 (revisi 2026-12-07): bot admin, salinan admin, ekspor, divisi, batas mingguan multi-hari, akhir sebenarnya,
NPP dipakai ulang, dan riwayat CRUD."""

from io import BytesIO

import pytest
from openpyxl import load_workbook

from app import migrate
from app.db import connect
from conftest import booking_body, callback_update, flush, hdr, make_driver, post_update
from test_admin_bot import ADMIN_CHAT, DRIVER_CHAT, bot, link_admin, messages_to_admin, setup  # noqa: F401


def book(setup, **extra):
    (client, csrf), driver, division_id = setup
    r = client.post("/api/admin/bookings", headers=hdr(csrf), json=booking_body(driver["id"], division_id, **extra))
    assert r.status_code == 201, r.text
    return r.json()["booking"]["id"]


def status_of(conn, booking_id):
    return conn.execute("SELECT status, cancel_reason, cancelled_by FROM booking WHERE id = ?", (booking_id,)).fetchone()


def test_admin_single_candidate_oke_selesai_notifies_driver_and_audits_admin(setup, tclient, tapp, tg, conn, clock):
    link_admin(conn)
    booking = book(setup)
    flush(tapp)
    tg.sent.clear()
    bot(tclient, "/oke")
    assert status_of(conn, booking)["status"] == "active"
    flush(tapp)
    assert "Jadwal Diterima" in tg.to(DRIVER_CHAT)[-1]["text"]
    clock.advance(hours=5)
    bot(tclient, "/selesai")
    assert status_of(conn, booking)["status"] == "completed"
    actors = conn.execute("SELECT action, actor_type, actor_admin_id FROM audit_log WHERE entity_type = 'booking' "
                          "AND action IN ('confirm', 'complete')").fetchall()
    assert [tuple(r) for r in actors] == [("confirm", "admin", 1), ("complete", "admin", 1)]


def test_admin_picks_among_many_and_cancel_reason_survives_the_button(setup, tclient, tapp, tg, conn):
    link_admin(conn)
    first, second = book(setup), book(setup, start_time="17:00", end_time="18:00")
    bot(tclient, "/cancel  mobil rusak")
    picker = tg.to(ADMIN_CHAT)[-1]
    rows = picker["markup"]["inline_keyboard"]
    assert [r[0]["callback_data"] for r in rows] == [f"a:cancel:{first}", f"a:cancel:{second}", "cancel"]
    assert "Budi Santoso" in rows[0][0]["text"] and "Maya" in rows[0][0]["text"]
    stranger = callback_update(f"a:cancel:{second}", user=9999)
    post_update(tclient, stranger)
    assert status_of(conn, second)["status"] == "pending"
    update = callback_update(f"a:cancel:{second}", user=ADMIN_CHAT)
    update["callback_query"]["message"]["text"] = picker["text"]
    post_update(tclient, update)
    assert tuple(status_of(conn, second)) == ("cancelled", "mobil rusak", "admin")
    assert status_of(conn, first)["status"] == "pending"
    kinds = [tuple(r) for r in conn.execute("SELECT to_group, admin_id IS NULL FROM telegram_message "
                                            "WHERE booking_id = ? AND kind = 'booking_cancelled' ORDER BY id", (second,))]
    assert kinds == [(0, 1), (1, 1)]  # driver dan grup


def test_driver_actions_are_copied_to_every_linked_admin(setup, tclient, tg, conn):
    link_admin(conn)
    conn.execute("INSERT INTO admin (email, password_hash, display_name, created_at, telegram_user_id, telegram_chat_id) "
                 "VALUES ('b@example.test', 'h', 'Dua', 'x', 7100, 7100)")
    booking = book(setup)
    conn.execute("DELETE FROM telegram_message")
    bot(tclient, "/oke", user=DRIVER_CHAT)
    assert status_of(conn, booking)["status"] == "active"
    assert sorted(m["chat_id"] for m in messages_to_admin(conn)) == [7001, 7100]


def test_division_crud_rules(setup, conn):
    (client, csrf), _, division_id = setup
    h = hdr(csrf)
    made = client.post("/api/admin/divisions", headers=h, json={"name": "Baru"})
    assert made.status_code == 201
    assert client.post("/api/admin/divisions", headers=h, json={"name": "baru"}).status_code == 409
    renamed = client.patch(f"/api/admin/divisions/{made.json()['id']}", headers=h, json={"name": "Baru Sekali"})
    assert renamed.json()["name"] == "Baru Sekali"
    assert client.delete(f"/api/admin/divisions/{made.json()['id']}", headers=h).json() == {"result": "deleted"}
    book(setup)
    conn.execute("UPDATE admin SET is_active = 0 WHERE role = 'employee'")  # tinggal dipakai riwayat dan katalog
    assert client.delete(f"/api/admin/divisions/{int(division_id)}", headers=h).json() == {"result": "deleted"}
    other = client.post("/api/admin/divisions", headers=h, json={"name": "Ada Orang"}).json()["id"]
    client.post("/api/admin/employees", headers=h, json={"npp": "A001", "display_name": "A", "division_id": other,
                                                         "temporary_password": "sandi-sementara"})
    r = client.delete(f"/api/admin/divisions/{other}", headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "division_has_employees"


def test_deleted_employee_frees_npp_and_new_owner_can_log_in(setup, conn):
    (client, csrf), _, division_id = setup
    body = {"npp": "N100", "display_name": "Lama", "division_id": int(division_id), "temporary_password": "sandi-sementara"}
    old = client.post("/api/admin/employees", headers=hdr(csrf), json=body).json()["id"]
    assert client.delete(f"/api/admin/employees/{old}", headers=hdr(csrf)).status_code == 204
    r = client.post("/api/admin/employees", headers=hdr(csrf), json={**body, "display_name": "Baru",
                                                                     "temporary_password": "sandi-baru-123"})
    assert r.status_code == 201
    fresh = type(client)(client.app, base_url="https://testserver")
    login = fresh.post("/api/employee/login", json={"identifier": "n100", "password": "sandi-baru-123"})
    assert login.status_code == 200 and login.json()["employee"]["id"] == r.json()["id"]


def test_weekly_limit_counts_every_week_a_multi_day_booking_touches(setup, conn):
    (client, csrf), driver, division_id = setup
    link_admin(conn)
    long = book(setup, schedule_type="full_day", start_date="2026-11-27", end_date="2026-12-01", start_time=None,
                end_time=None)
    conn.execute("UPDATE booking SET status = 'active' WHERE id = ?", (long,))
    for day, expected in (("2026-11-25", 409), ("2026-12-03", 409), ("2026-12-08", 201)):
        r = client.post("/api/admin/bookings", headers=hdr(csrf),
                        json=booking_body(driver["id"], division_id, start_date=day, end_date=day))
        assert r.status_code == expected, (day, r.text)


def slots(*dates):
    return [{"date": d, "start_time": "08:00", "end_time": "10:00"} for d in dates]


def history_body(driver_id, division_id, **extra):
    return booking_body(driver_id, division_id, start_date="2026-10-31", end_date="2026-11-02", start_time=None,
                        end_time=None, day_slots=slots("2026-10-31", "2026-11-01", "2026-11-02"), status="selesai",
                        destination="=HYPERLINK(1)", **extra)


def test_history_crud_is_silent_audited_soft_and_exported(setup, tapp, tg, conn):
    (client, csrf), driver, division_id = setup
    h = hdr(csrf)
    future = client.post("/api/admin/history", headers=h, json={**history_body(driver["id"], division_id),
                                                                "start_date": "2026-12-29", "end_date": "2026-12-30",
                                                "day_slots": slots("2026-12-29", "2026-12-30")})
    assert future.status_code == 422 and future.json()["error"]["code"] == "end_in_future"
    made = client.post("/api/admin/history", headers=h, json=history_body(driver["id"], division_id))
    assert made.status_code == 201, made.text
    booking = made.json()["id"]
    assert made.json()["status"] == "selesai" and made.json()["completed_at"] == "2026-11-02T10:00:00+07:00"

    for month, expected in (("2026-10", 1), ("2026-11", 2), ("2026-12", 0)):  # satu baris per hari (PRD 17 S4)
        r = client.get("/api/admin/history/export", params={"month": month})
        sheet = load_workbook(BytesIO(r.content)).active
        assert sheet.max_row - 1 == expected, month
    sheet = load_workbook(BytesIO(client.get("/api/admin/history/export", params={"month": "2026-11"}).content)).active
    assert sheet["I2"].value == "=HYPERLINK(1)" and sheet["I2"].data_type == "s"

    changed = client.patch(f"/api/admin/history/{booking}", headers=h,
                           json={"status": "dibatalkan", "cancel_reason": "salah catat"})
    assert changed.json()["status"] == "dibatalkan" and changed.json()["completed_at"] is None
    assert client.delete(f"/api/admin/history/{booking}", headers=h).status_code == 204
    assert client.get(f"/api/admin/bookings/{booking}").status_code == 404
    assert client.get("/api/public/history").json()["total"] == 0
    assert client.delete(f"/api/admin/history/{booking}", headers=h).status_code == 404
    assert [r[0] for r in conn.execute("SELECT action FROM audit_log WHERE entity_type = 'booking' ORDER BY id")] == [
        "create", "update", "delete"]
    assert conn.execute("SELECT COUNT(*) FROM telegram_message").fetchone()[0] == 0

    open_booking = book(setup)
    r = client.delete(f"/api/admin/history/{open_booking}", headers=h)
    assert r.status_code == 409 and r.json()["error"]["code"] == "booking_not_history"


def past(setup, **extra):
    (client, csrf), driver, division_id = setup
    r = client.post("/api/admin/history", headers=hdr(csrf), json={**history_body(driver["id"], division_id), **extra})
    assert r.status_code == 201, r.text
    return r.json()


def patch(setup, booking_id, **changes):
    client, csrf = setup[0]
    return client.patch(f"/api/admin/history/{booking_id}", headers=hdr(csrf), json=changes)


def test_history_patch_never_keeps_cancel_reason_on_completed(setup, conn):
    booking = past(setup)["id"]
    r = patch(setup, booking, cancel_reason="tidak boleh")
    assert r.status_code == 200 and r.json()["cancel_reason"] is None


def test_history_patch_keeps_old_requester_when_employee_unchanged_even_if_gone(setup, conn):
    made = past(setup)
    employee = made["requester_employee_id"]
    conn.execute("UPDATE admin SET is_active = 0, deleted_at = 'x', display_name = 'Nama Lain' WHERE id = ?", (employee,))
    r = patch(setup, made["id"], requester_employee_id=employee, category_id=made["category_id"], destination="Baru")
    assert r.status_code == 200, r.text
    for key in ("requester_name", "division_id", "category_id", "requester_employee_id"):
        assert r.json()[key] == made[key], key


def test_history_patch_resending_schedule_keeps_actual_completion(setup, conn):
    made = past(setup)
    conn.execute("UPDATE booking SET completed_at = '2026-11-02T01:15:42Z' WHERE id = ?", (made["id"],))
    r = patch(setup, made["id"], schedule_type="per_jam", start_date="2026-10-31", end_date="2026-11-02",
              day_slots=slots("2026-10-31", "2026-11-01", "2026-11-02"), destination="Baru")
    assert r.json()["completed_at"] == "2026-11-02T08:15:42+07:00"


def test_history_patch_accepts_multi_day_end_date_per_jam_and_full_day(setup, conn):
    booking = past(setup)["id"]
    r = patch(setup, booking, end_date="2026-11-05",
              day_slots=slots("2026-10-31", "2026-11-01", "2026-11-02", "2026-11-03", "2026-11-04", "2026-11-05"))
    assert r.status_code == 200 and r.json()["end_at"] == "2026-11-05T10:00:00+07:00", r.text
    r = patch(setup, booking, schedule_type="full_day", start_date="2026-11-02", end_date="2026-11-06")
    assert r.status_code == 200, r.text
    assert (r.json()["start_at"], r.json()["end_at"], r.json()["completed_at"]) == (
        "2026-11-02T07:30:00+07:00", "2026-11-06T17:00:00+07:00", "2026-11-06T17:00:00+07:00")
    r = patch(setup, booking, end_date="2026-11-13")
    assert r.json()["end_at"] == "2026-11-13T17:00:00+07:00", r.text
    r = patch(setup, booking, end_date="2026-12-30")
    assert r.status_code == 422 and r.json()["error"]["code"] == "end_in_future"


def test_public_timeline_follows_actual_end(setup, tclient, conn, clock):
    link_admin(conn)
    booking = book(setup, end_time="15:00")
    conn.execute("UPDATE booking SET status = 'active' WHERE id = ?", (booking,))
    clock.advance(days=1)  # masih berjalan melewati jadwal: tetap ada di timeline hari ini
    body = tclient.get("/api/public/dashboard", params={"date": "2026-11-24"}).json()
    [item] = [b for row in body["timeline"]["items"] for b in row["bookings"]]
    assert item["status"] == "berjalan" and item["completed_at"] is None


def test_migration_0016_up_down_up_and_guard(tmp_path):
    conn = connect(str(tmp_path / "m.db"))
    migrate.up(conn, target=15)
    before = [tuple(r) for r in conn.execute("SELECT id, name FROM division ORDER BY id")]
    assert migrate.up(conn, target=16) == [16]
    assert {"SDMUK", "MLK", "PMU"} <= {r[0] for r in conn.execute("SELECT name FROM division")}
    assert migrate.down(conn) == [16]
    assert [tuple(r) for r in conn.execute("SELECT id, name FROM division ORDER BY id")] == before
    migrate.up(conn, target=16)
    pmu = conn.execute("SELECT id FROM division WHERE name = 'PMU'").fetchone()[0]
    conn.execute("INSERT INTO destination_category (division_id, name) VALUES (?, 'x')", (pmu,))
    with pytest.raises(Exception, match="down_ditolak"):
        migrate.down(conn)
