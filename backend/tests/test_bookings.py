from datetime import date, timedelta
import json
import threading

import pytest

from app import bookings
from app.audit import Actor
from app.bookings import list_page
from app.db import connect
from conftest import booking_body, hdr, link_driver, make_booking, make_driver

RUNNING = {"start_time": "09:00", "end_time": "12:00"}


def audit_rows(conn, entity_type="booking"):
    return conn.execute("SELECT * FROM audit_log WHERE entity_type = ? ORDER BY id", (entity_type,)).fetchall()


def post(session, body):
    client, csrf = session
    return client.post("/api/admin/bookings", json=body, headers=hdr(csrf))


def error(r):
    return r.status_code, r.json()["error"]["code"]


@pytest.fixture
def driver(session, conn):
    d = make_driver(session)
    link_driver(conn, d["id"])
    return d


def test_create_success_audit_and_hook(session, conn, admin_id, driver, division_id, notifier):
    r = post(session, booking_body(driver["id"], division_id, notes="Bawa berkas"))
    assert r.status_code == 201
    r = r.json()
    b = r["booking"]
    assert (b["status"], b["status_label"], b["overdue"], b["source"]) == ("menunggu_konfirmasi", "Menunggu Konfirmasi", False, "web")
    assert b["ack_at"] is None and b["cancelled_by"] is None and b["cancel_reason"] is None
    assert (b["start_at"], b["end_at"]) == ("2026-11-23T14:00:00+07:00", "2026-11-23T16:00:00+07:00")
    assert (b["division"], b["driver"]["name"], b["created_by"]["id"], b["notes"]) == ("Operasional", "Budi Santoso", admin_id, "Bawa berkas")
    assert "overlap_count" not in r and r["warnings"] == []
    (row,) = audit_rows(conn)
    assert (row["action"], row["entity_id"], row["actor_admin_id"]) == ("create", b["id"], admin_id)
    assert row["before_json"] is None and json.loads(row["after_json"])["status"] == "pending"
    assert notifier.calls == [("booking_confirm_request", b["id"], driver["id"]),
                              ("booking_created", b["id"], driver["id"])]
    assert session[0].get(f"/api/admin/bookings/{b['id']}").json() == b


def test_division_required_and_valid(session, driver, division_id, conn):
    body = booking_body(driver["id"], division_id)
    del body["division_id"]
    assert error(post(session, {**body, "requester_employee_id": 999})) == (422, "employee_invalid")
    without_employee = {key: value for key, value in body.items() if key != "requester_employee_id"}
    assert post(session, without_employee).status_code == 422
    conn.execute("UPDATE division SET is_active = 0")
    assert error(post(session, body)) == (422, "division_invalid")
    assert conn.execute("SELECT COUNT(*) FROM booking").fetchone()[0] == 0


def test_past_date_and_earlier_hour_today_rejected_future_hour_allowed(session, driver, division_id):
    # jam sekarang 10:00 WIB (ARD 32 M6)
    body = booking_body(driver["id"], division_id)
    assert error(post(session, {**body, "start_date": "2026-11-22", "end_date": "2026-11-22"})) == (422, "start_in_past")
    assert error(post(session, {**body, **RUNNING})) == (422, "start_in_past")
    assert error(post(session, {**body, "start_time": "09:30", "end_time": "11:00"})) == (422, "start_in_past")
    assert post(session, {**body, "start_time": "10:30", "end_time": "11:00"}).status_code == 201


def test_full_day_today_allowed_after_work_start_but_past_date_rejected(session, driver, division_id):
    # jam sekarang 10:00 WIB, Full day hari ini mulai 07:30 sudah lewat tetap boleh (keputusan pengguna 2026-12-06)
    body = {**booking_body(driver["id"], division_id), "schedule_type": "full_day", "start_time": None, "end_time": None}
    assert error(post(session, {**body, "start_date": "2026-11-22", "end_date": "2026-11-22"})) == (422, "start_in_past")
    r = post(session, {**body, "start_date": "2026-11-23", "end_date": "2026-11-23"})
    assert r.status_code == 201 and r.json()["booking"]["start_at"] == "2026-11-23T07:30:00+07:00"


def test_moving_booking_into_the_past_is_rejected_but_other_edits_are_not(session, driver, division_id):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id, start_time="14:00", end_time="16:00")["booking"]
    url = f"/api/admin/bookings/{b['id']}"
    assert error(client.patch(url, json={"start_time": "09:00"}, headers=hdr(csrf))) == (422, "start_in_past")
    assert error(client.patch(url, json={"start_date": "2026-11-22", "end_date": "2026-11-22"},
                              headers=hdr(csrf))) == (422, "start_in_past")
    assert client.patch(url, json={"start_time": "13:00"}, headers=hdr(csrf)).status_code == 200
    started = make_booking(session, driver["id"], division_id, start_time="08:00", end_time="09:00")["booking"]
    assert client.patch(f"/api/admin/bookings/{started['id']}", json={"notes": "Tetap bisa"}, headers=hdr(csrf)).status_code == 200


@pytest.mark.parametrize(
    "patch,code",
    [
        ({"end_time": "14:00"}, "invalid_range"),
        ({"end_date": "2026-11-22"}, "invalid_range"),
    ],
)
def test_range_validation(session, driver, division_id, patch, code):
    assert error(post(session, booking_body(driver["id"], division_id, **patch))) == (422, code)


EXTREME = ("0001-01-01", "9999-12-31", "1999-12-31", "2101-01-01")


@pytest.mark.parametrize("day", EXTREME)
@pytest.mark.parametrize("field", ["start_date", "end_date"])
def test_create_rejects_dates_outside_bounds(session, conn, driver, division_id, field, day):
    body = booking_body(driver["id"], division_id, **{field: day})
    assert error(post(session, body)) == (422, "date_out_of_bounds")
    assert conn.execute("SELECT COUNT(*) FROM booking").fetchone()[0] == 0
    assert audit_rows(conn) == []


@pytest.mark.parametrize("day", EXTREME)
@pytest.mark.parametrize("field", ["start_date", "end_date"])
def test_edit_rejects_dates_outside_bounds(session, conn, driver, division_id, field, day):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id)["booking"]
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={field: day}, headers=hdr(csrf))
    assert error(r) == (422, "date_out_of_bounds")
    assert len(audit_rows(conn)) == 1


@pytest.mark.parametrize("day", EXTREME)
@pytest.mark.parametrize("field", ["date", "from", "to"])
def test_list_rejects_dates_outside_bounds(session, field, day):
    client, _ = session
    params = {field: day}
    if field != "date":
        params = {"from": "2026-11-23", "to": "2026-11-23", **params}
    r = client.get("/api/admin/bookings", params=params)
    assert error(r) == (422, "date_out_of_bounds")
    assert r.json()["error"]["details"][0]["field"] == field


@pytest.mark.parametrize("day", EXTREME)
@pytest.mark.parametrize("field", ["start_date", "end_date"])
def test_overlap_check_rejects_dates_outside_bounds(session, driver, field, day):
    client, _ = session
    q = {"driver_id": driver["id"], "start_date": "2026-11-23", "end_date": "2026-11-23", "start_time": "14:00", "end_time": "16:00"}
    r = client.get("/api/admin/bookings/overlap-check", params={**q, field: day})
    assert error(r) == (422, "date_out_of_bounds")


def test_bound_dates_themselves_are_accepted(session):
    client, _ = session
    for day in ("2000-01-01", "2100-12-31"):
        assert client.get("/api/admin/bookings", params={"date": day}).status_code == 200


def test_unknown_inactive_driver(session, driver, division_id):
    assert error(post(session, booking_body(999, division_id))) == (404, "driver_not_found")
    session[0].patch(f"/api/admin/drivers/{driver['id']}", json={"is_active": False}, headers=hdr(session[1]))
    assert error(post(session, booking_body(driver["id"], division_id))) == (422, "driver_inactive")


def test_overlap_with_active_or_pending_is_rejected_and_touching_is_not(session, conn, driver, division_id):
    client, csrf = session
    first = make_booking(session, driver["id"], division_id)["booking"]
    cancelled = make_booking(session, driver["id"], division_id, start_time="17:00", end_time="18:00")["booking"]
    client.post(f"/api/admin/bookings/{cancelled['id']}/cancel", headers=hdr(csrf))
    pend = conn.execute(
        "INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, status, "
        "created_by_admin_id, created_at, updated_at) VALUES (?, 'M', ?, 'T', 'per_jam', '2026-11-23T11:00:00Z', "
        "'2026-11-23T12:00:00Z', 'pending', 1, '2026-11-23T00:00:00Z', '2026-11-23T00:00:00Z')", (driver["id"], division_id)).lastrowid
    before = len(audit_rows(conn))
    r = post(session, booking_body(driver["id"], division_id, start_time="15:00", end_time="17:00"))
    assert error(r) == (409, "booking_overlap")
    assert [d["booking_id"] for d in r.json()["error"]["details"]] == [first["id"]]
    r = post(session, booking_body(driver["id"], division_id, start_time="18:30", end_time="19:30"))
    assert [d["booking_id"] for d in r.json()["error"]["details"]] == [pend]
    assert len(audit_rows(conn)) == before
    make_booking(session, driver["id"], division_id, start_time="16:00", end_time="17:00")  # bersentuhan saja
    make_booking(session, driver["id"], division_id, start_time="17:00", end_time="18:00")  # yang dibatalkan tidak dihitung
    other = make_driver(session, name="Lain", vehicle_plate="B 2 A")
    make_booking(session, other["id"], division_id)
    q = {"driver_id": driver["id"], "start_date": "2026-11-23", "end_date": "2026-11-23", "start_time": "15:30", "end_time": "18:30"}
    check = client.get("/api/admin/bookings/overlap-check", params=q).json()
    assert check["count"] == 4 and check["bookings"][0]["id"] == first["id"]
    assert check["bookings"][-1]["status"] == "menunggu_konfirmasi"
    check = client.get("/api/admin/bookings/overlap-check", params={**q, "exclude_booking_id": first["id"]}).json()
    assert check["count"] == 3
    assert client.get("/api/admin/bookings/overlap-check", params={**q, "end_time": "13:00"}).status_code == 422


def test_edit_rejects_overlap_only_when_schedule_or_driver_changes(session, conn, driver, division_id):
    client, csrf = session
    a = make_booking(session, driver["id"], division_id)["booking"]
    b = make_booking(session, driver["id"], division_id, start_time="16:00", end_time="18:00")["booking"]

    def patch(booking_id, body):
        return client.patch(f"/api/admin/bookings/{booking_id}", json=body, headers=hdr(csrf))

    assert error(patch(b["id"], {"start_time": "15:00"})) == (409, "booking_overlap")
    assert patch(b["id"], {"destination": "Baru"}).status_code == 200
    legacy = conn.execute(
        "INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, status, "
        "created_by_admin_id, created_at, updated_at) VALUES (?, 'M', ?, 'T', 'per_jam', '2026-11-23T07:30:00Z', "
        "'2026-11-23T08:30:00Z', 'active', 1, '2026-11-23T00:00:00Z', '2026-11-23T00:00:00Z')", (driver["id"], division_id)).lastrowid
    assert patch(legacy, {"notes": "Tetap bisa diedit"}).status_code == 200
    assert error(patch(legacy, {"end_time": "16:00"})) == (409, "booking_overlap")
    other = make_driver(session, name="Lain", vehicle_plate="B 2 A")
    make_booking(session, other["id"], division_id)
    assert error(patch(a["id"], {"driver_id": other["id"]})) == (409, "booking_overlap")
    assert patch(b["id"], {"driver_id": other["id"]}).status_code == 200


def test_unlinked_driver_cannot_be_booked(session, conn, division_id):
    d = make_driver(session, name="Belum", vehicle_plate="B 7 Z")
    r = post(session, booking_body(d["id"], division_id))
    assert error(r) == (422, "driver_not_linked")
    assert r.json()["error"]["details"] == [{"field": "driver_id", "reason": "driver_not_linked"}]
    assert conn.execute("SELECT COUNT(*) FROM booking").fetchone()[0] == 0
    link_driver(conn, d["id"], chat_id=7001)
    assert post(session, booking_body(d["id"], division_id)).status_code == 201


def test_driver_checks_run_in_documented_order(session, conn, division_id):
    client, csrf = session
    d = make_driver(session, name="Urut", vehicle_plate="B 6 Z")
    client.patch(f"/api/admin/drivers/{d['id']}", json={"is_on_leave": True}, headers=hdr(csrf))
    assert error(post(session, booking_body(d["id"], division_id))) == (422, "driver_on_leave")
    client.patch(f"/api/admin/drivers/{d['id']}", json={"is_active": False}, headers=hdr(csrf))
    assert error(post(session, booking_body(d["id"], division_id))) == (422, "driver_inactive")
    client.patch(f"/api/admin/drivers/{d['id']}", json={"is_active": True, "is_on_leave": False}, headers=hdr(csrf))
    assert error(post(session, {**booking_body(d["id"], division_id), "division_id": 999})) == (422, "driver_not_linked")


def test_driver_on_leave_cannot_be_booked(session, driver, division_id):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id)["booking"]
    client.patch(f"/api/admin/drivers/{driver['id']}", json={"is_on_leave": True}, headers=hdr(csrf))
    r = post(session, booking_body(driver["id"], division_id))
    assert error(r) == (422, "driver_on_leave") and r.json()["error"]["details"][0]["field"] == "driver_id"
    other = make_driver(session, name="Lain", vehicle_plate="B 9 Z")
    moved = make_booking(session, other["id"], division_id)["booking"]
    r = client.patch(f"/api/admin/bookings/{moved['id']}", json={"driver_id": driver["id"]}, headers=hdr(csrf))
    assert error(r) == (422, "driver_on_leave")
    # booking yang sudah ada tetap bisa diedit selama driver tidak diganti
    assert client.patch(f"/api/admin/bookings/{b['id']}", json={"destination": "Baru"}, headers=hdr(csrf)).status_code == 200


@pytest.mark.usefixtures("legacy_multi_day")
def test_full_day_multi_day_uses_work_hours_of_first_and_last_day_and_occupies_driver(session, driver, division_id):
    client, csrf = session
    r = post(session, booking_body(driver["id"], division_id, schedule_type="full_day", end_date="2026-11-27",
                                   start_time=None, end_time=None))
    assert r.status_code == 201
    b = r.json()["booking"]
    assert (b["start_at"], b["end_at"]) == ("2026-11-23T07:30:00+07:00", "2026-11-27T17:00:00+07:00")  # selesai Jumat
    for day in ("2026-11-23", "2026-11-25", "2026-11-27"):
        assert [i["id"] for i in client.get("/api/admin/bookings", params={"date": day}).json()["items"]] == [b["id"]], day
    inside = post(session, booking_body(driver["id"], division_id, start_date="2026-11-25", end_date="2026-11-25"))
    assert error(inside)[0] == 409
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"end_date": "2026-11-24"}, headers=hdr(csrf))
    assert r.status_code == 200 and r.json()["booking"]["end_at"] == "2026-11-24T16:30:00+07:00"


def test_no_artificial_limit_on_how_many_or_how_long_bookings_are_when_they_do_not_overlap(session, driver, division_id):
    made = [
        make_booking(session, driver["id"], division_id, start_time=f"{h:02}:00", end_time=f"{h + 1:02}:00")["booking"]["id"]
        for h in range(1, 23)
    ]
    assert len(set(made)) == 22
    whole_day = make_booking(session, driver["id"], division_id, start_date="2026-11-24", end_date="2026-11-24",
                             start_time="01:00", end_time="23:30")["booking"]
    assert whole_day["start_at"] == "2026-11-24T01:00:00+07:00" and whole_day["end_at"] == "2026-11-24T23:30:00+07:00"
    others = [
        make_booking(session, driver["id"], division_id, start_date=f"2026-12-{d:02}", end_date=f"2026-12-{d:02}")["booking"]["id"]
        for d in range(1, 29)
    ]
    assert len(set(others)) == 28


def test_full_day_uses_work_hours_and_rejects_client_times(session, driver, division_id):
    client, csrf = session
    one = make_booking(session, driver["id"], division_id, schedule_type="full_day", start_date="2026-11-24",
                       end_date=None, start_time=None, end_time=None)["booking"]
    assert (one["start_at"], one["end_at"]) == ("2026-11-24T07:30:00+07:00", "2026-11-24T16:30:00+07:00")
    for times in ({"start_time": "08:00", "end_time": None}, {"start_time": None, "end_time": "17:00"}):
        r = post(session, booking_body(driver["id"], division_id, schedule_type="full_day", start_date="2026-11-26",
                                       end_date=None, **times))
        assert error(r) == (422, "validation_error")
        assert r.json()["error"]["details"][0]["reason"] == "full_day_time_fixed"
    # PATCH dari per_jam ke full_day menghitung ulang jam; ke per_jam kembali memakai jam yang tersimpan.
    b = make_booking(session, driver["id"], division_id, start_date="2026-11-27", end_date="2026-11-27")["booking"]
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"schedule_type": "full_day"}, headers=hdr(csrf))
    assert r.status_code == 200
    assert (r.json()["booking"]["start_at"], r.json()["booking"]["end_at"]) == (
        "2026-11-27T07:30:00+07:00", "2026-11-27T17:00:00+07:00")
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"start_time": "08:00"}, headers=hdr(csrf))
    assert error(r) == (422, "validation_error")


def test_full_day_hours_depend_on_weekday():
    from app import bookings

    # 2026-11-23 Senin, 27 Jumat, 28 Sabtu, 29 Minggu; WIB = UTC+7. Hanya Jumat selesai 17:00.
    for day, end in ((23, "09:30"), (26, "09:30"), (27, "10:00"), (28, "09:30"), (29, "09:30")):
        start_at, end_at = bookings.span(bookings.date(2026, 11, day), None, None, None, "full_day")
        assert (start_at, end_at) == (f"2026-11-{day}T00:30:00Z", f"2026-11-{day}T{end}:00Z")


def test_end_is_optional_and_never_overdue(session, conn, clock, driver, division_id):
    client, csrf = session
    r = make_booking(session, driver["id"], division_id, end_date=None, **{**RUNNING, "end_time": None})["booking"]
    assert r["end_at"] is None and r["status"] == "berjalan" and r["overdue"] is False
    clock.advance(days=3)
    got = bookings.get(conn, clock(), r["id"])  # sesi admin sudah kedaluwarsa, jadi baca lewat lapisan data
    assert got["status"] == "berjalan" and got["overdue"] is False
    clock.advance(days=-3)
    done = client.post(f"/api/admin/bookings/{r['id']}/complete", headers=hdr(csrf))
    assert done.status_code == 200 and done.json()["end_at"] == "2026-11-23T10:00:00+07:00"


@pytest.mark.parametrize("body", [{"end_time": None}, {"end_date": None}])
def test_end_date_and_time_must_come_together(session, driver, division_id, body):
    client, csrf = session
    r = post(session, booking_body(driver["id"], division_id, **body))
    assert error(r) == (422, "validation_error")
    assert r.json()["error"]["details"] == [{"field": "end_time", "reason": "end_incomplete"}]
    b = make_booking(session, driver["id"], division_id)["booking"]
    r = client.patch(f"/api/admin/bookings/{b['id']}", json=body, headers=hdr(csrf))
    assert error(r) == (422, "validation_error")
    assert r.json()["error"]["details"][0]["reason"] == "end_incomplete"


def test_patch_can_clear_and_fill_end(session, driver, division_id):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id)["booking"]
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"end_date": None, "end_time": None}, headers=hdr(csrf))
    assert r.status_code == 200 and r.json()["booking"]["end_at"] is None
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"end_date": "2026-11-23", "end_time": "18:00"}, headers=hdr(csrf))
    assert r.status_code == 200 and r.json()["booking"]["end_at"] == "2026-11-23T18:00:00+07:00"
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"end_time": "18:30"}, headers=hdr(csrf))
    assert r.json()["booking"]["end_at"] == "2026-11-23T18:30:00+07:00"


def test_open_ended_booking_blocks_until_midnight(session, driver, division_id):
    # PRD 19 U11: jam selesai kosong memblokir driver sampai 24:00 WIB hari itu, bukan hanya jam mulainya.
    client, _ = session
    open_ = make_booking(session, driver["id"], division_id, start_time="14:00", end_date=None, end_time=None)["booking"]
    ok = make_booking(session, driver["id"], division_id, start_time="12:00", end_time="14:00")["booking"]
    assert ok["id"] != open_["id"]
    for window in (("14:30", "15:00"), ("15:00", "16:00"), ("20:00", "21:00")):
        r = post(session, booking_body(driver["id"], division_id, start_time=window[0], end_time=window[1]))
        assert r.status_code == 409 and r.json()["error"]["code"] == "booking_overlap", window
    r = post(session, booking_body(driver["id"], division_id, start_date="2026-11-25", end_date="2026-11-25"))
    assert r.status_code == 201
    other = make_driver(session, name="Lain", vehicle_plate="B 8 Z")
    make_booking(session, other["id"], division_id, start_time="14:00", end_time="15:00")
    q = {"driver_id": driver["id"], "start_date": "2026-11-23", "start_time": "13:00"}
    check = client.get("/api/admin/bookings/overlap-check", params=q).json()
    assert check["count"] == 2  # open 14:00 dan 12:00-14:00 sama-sama bentrok dengan mulai 13:00 sampai 24:00
    q = {"driver_id": driver["id"], "start_date": "2026-11-23", "start_time": "15:00"}
    assert client.get("/api/admin/bookings/overlap-check", params=q).json()["count"] == 1
    half = {"driver_id": driver["id"], "start_date": "2026-11-23", "start_time": "15:00", "end_time": "16:00"}
    assert client.get("/api/admin/bookings/overlap-check", params=half).status_code == 422
    # Booking yang mulai sebelum booking tanpa akhir, tetapi berakhir tepat di jam mulainya, tidak bentrok.
    assert make_booking(session, driver["id"], division_id, start_time="11:00", end_time="12:00")


def test_open_ended_running_booking_has_one_row_per_date_until_closed(session, conn, clock, driver, division_id):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id, end_date=None, **{**RUNNING, "end_time": None})["booking"]
    later = clock.value + timedelta(days=2)  # masih berjalan dua hari kemudian (PRD 20 V5)
    rows = list_page(conn, later, date(2026, 11, 23), date(2026, 12, 30), None, None, 1, 20)["items"]
    assert [(i["id"], i["row_date"]) for i in rows] == [(b["id"], f"2026-11-{d}") for d in (23, 24, 25)]
    assert rows[-1]["row_end_at"] is None
    assert client.get("/api/admin/bookings", params={"date": "2026-12-30"}).json()["total"] == 0
    assert client.get("/api/admin/bookings", params={"date": "2026-11-22"}).json()["total"] == 0
    client.post(f"/api/admin/bookings/{b['id']}/complete", headers=hdr(csrf))
    assert client.get("/api/admin/bookings", params={"date": "2026-11-23"}).json()["total"] == 1
    assert client.get("/api/admin/bookings", params={"date": "2026-11-24"}).json()["total"] == 0


def test_list_default_today_filters_labels_and_pagination(session, conn, driver, division_id):
    client, csrf = session
    sched = make_booking(session, driver["id"], division_id)["booking"]
    run = make_booking(session, driver["id"], division_id, **RUNNING)["booking"]
    done = make_booking(session, driver["id"], division_id, start_time="08:00", end_time="09:00")["booking"]
    client.post(f"/api/admin/bookings/{done['id']}/complete", headers=hdr(csrf))
    gone = make_booking(session, driver["id"], division_id, start_time="17:00", end_time="18:00")["booking"]
    client.post(f"/api/admin/bookings/{gone['id']}/cancel", headers=hdr(csrf))
    pend = conn.execute(
        "INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, status, source, "
        "created_by_admin_id, created_at, updated_at) VALUES (?, 'M', ?, 'T', 'per_jam', '2026-11-23T09:00:00Z', "
        "'2026-11-23T10:00:00Z', 'pending', 'telegram_group', 1, '2026-11-23T00:00:00Z', '2026-11-23T00:00:00Z')", (driver["id"], division_id)).lastrowid
    items = client.get("/api/admin/bookings").json()["items"]
    by_id = {i["id"]: (i["status"], i["status_label"]) for i in items}
    assert by_id == {
        sched["id"]: ("terjadwal", "Terkonfirmasi"), run["id"]: ("berjalan", "Sedang Jalan"), done["id"]: ("selesai", "Selesai"),
        gone["id"]: ("dibatalkan", "Dibatalkan"), pend: ("menunggu_konfirmasi", "Menunggu Konfirmasi"),
    }
    assert [i["start_at"] for i in items] == sorted(i["start_at"] for i in items)
    only = client.get("/api/admin/bookings", params=[("status", "berjalan"), ("status", "menunggu_konfirmasi")]).json()
    assert {i["id"] for i in only["items"]} == {run["id"], pend}
    page = client.get("/api/admin/bookings", params={"page": 2, "page_size": 2}).json()
    assert (page["total"], page["page"], len(page["items"])) == (5, 2, 2)
    assert client.get("/api/admin/bookings", params={"status": "ngawur"}).status_code == 422
    assert client.get("/api/admin/bookings", params={"from": "2026-11-23"}).status_code == 422
    assert client.get("/api/admin/bookings", params={"from": "2026-11-24", "to": "2026-11-23"}).status_code == 422
    assert client.get("/api/admin/bookings", params={"driver_id": 999}).json()["total"] == 0
    assert client.get("/api/admin/bookings/999").status_code == 404


def test_overdue_marker(session, driver, division_id):
    b = make_booking(session, driver["id"], division_id, start_time="08:00", end_time="09:00")["booking"]
    got = session[0].get(f"/api/admin/bookings/{b['id']}").json()
    assert (got["status"], got["overdue"]) == ("berjalan", True)


def test_edit_updates_audits_and_hooks(session, conn, driver, division_id, notifier):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id)["booking"]
    notifier.calls.clear()
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"destination": "Kantor Pusat", "end_time": "17:00", "notes": "x"}, headers=hdr(csrf))
    assert r.status_code == 200
    got = r.json()["booking"]
    assert (got["destination"], got["end_at"], got["status"]) == ("Kantor Pusat", "2026-11-23T17:00:00+07:00", "menunggu_konfirmasi")  # FR-43
    rows = audit_rows(conn)
    assert [x["action"] for x in rows] == ["create", "update"]
    assert json.loads(rows[1]["changed_fields"]) == ["ack_at", "destination", "end_at", "notes", "status"]
    assert json.loads(rows[1]["before_json"])["destination"] == "Bandara Halim"
    assert notifier.kinds == ["booking_updated", "booking_updated"]  # pribadi dan grup (ARD 32 M4)
    cleared = client.patch(f"/api/admin/bookings/{b['id']}", json={"notes": ""}, headers=hdr(csrf)).json()["booking"]
    assert cleared["notes"] is None


def test_edit_without_change_writes_nothing(session, conn, driver, division_id, notifier):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id)["booking"]
    notifier.calls.clear()
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"destination": "Bandara Halim", "start_time": "14:00", "notes": None}, headers=hdr(csrf))
    assert r.status_code == 200 and r.json()["booking"]["updated_at"] == b["updated_at"]
    assert len(audit_rows(conn)) == 1 and notifier.calls == []


COMPLETED_PATCHES = [
    {"requester_name": "Rina"},
    {"division_id": "OTHER"},
    {"destination": "Revisi"},
    {"notes": "Catatan baru"},
    {"notes": None},
    {"schedule_type": "full_day"},
    {"start_date": "2026-11-24", "end_date": "2026-11-24"},
    {"start_date": "2026-11-23"},
    {"start_time": "08:00"},
    {"end_time": "11:30"},
    {"end_date": None, "end_time": None},
    {"driver_id": "OTHER"},
    {"destination": "Bandara Halim"},  # nilai sama dengan yang tersimpan
    {},
]


@pytest.mark.parametrize("patch", COMPLETED_PATCHES, ids=lambda p: ",".join(p) or "kosong")
def test_completed_booking_rejects_every_field(session, conn, notifier, driver, division_id, patch):
    client, csrf = session
    other_div = conn.execute("INSERT INTO division (name) VALUES ('Divisi Uji')").lastrowid
    other_driver = make_driver(session, name="Lain", vehicle_plate="B 8 Z")
    link_driver(conn, other_driver["id"], chat_id=7003)
    done = make_booking(session, driver["id"], division_id, start_time="08:00", end_time="09:00")["booking"]
    client.post(f"/api/admin/bookings/{done['id']}/complete", headers=hdr(csrf))
    body = {k: {"OTHER": other_div if k == "division_id" else other_driver["id"]}.get(v, v) for k, v in patch.items()}
    before = conn.execute("SELECT * FROM booking WHERE id = ?", (done["id"],)).fetchone()
    audits, calls = len(audit_rows(conn)), len(notifier.calls)
    r = client.patch(f"/api/admin/bookings/{done['id']}", json=body, headers=hdr(csrf))
    assert error(r) == (409, "booking_completed")
    assert tuple(conn.execute("SELECT * FROM booking WHERE id = ?", (done["id"],)).fetchone()) == tuple(before)
    assert len(audit_rows(conn)) == audits and len(notifier.calls) == calls


def test_cancelled_booking_and_unknown_booking_are_still_rejected(session, driver, division_id):
    client, csrf = session
    gone = make_booking(session, driver["id"], division_id)["booking"]
    client.post(f"/api/admin/bookings/{gone['id']}/cancel", headers=hdr(csrf))
    r = client.patch(f"/api/admin/bookings/{gone['id']}", json={"destination": "Revisi"}, headers=hdr(csrf))
    assert error(r) == (409, "booking_cancelled")
    assert client.patch("/api/admin/bookings/999", json={"destination": "x"}, headers=hdr(csrf)).status_code == 404


def test_edit_past_date_rejected_but_unchanged_start_date_allowed(session, conn, driver, division_id):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id)["booking"]
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"start_date": "2026-11-22", "end_date": "2026-11-22"}, headers=hdr(csrf))
    assert error(r) == (422, "start_in_past")
    conn.execute("UPDATE booking SET start_at = '2026-11-22T03:00:00Z', end_at = '2026-11-22T08:00:00Z' WHERE id = ?", (b["id"],))
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"end_time": "17:00", "destination": "Susulan"}, headers=hdr(csrf))
    assert r.status_code == 200 and r.json()["booking"]["start_at"] == "2026-11-22T10:00:00+07:00"
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"start_date": "2026-11-21", "end_date": "2026-11-21"}, headers=hdr(csrf))
    assert error(r) == (422, "start_in_past")
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"start_date": "2026-11-24", "end_date": "2026-11-23"}, headers=hdr(csrf))
    assert error(r) == (422, "invalid_range")


def test_edit_validates_division_and_driver_only_when_changed(session, conn, driver, division_id, notifier):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id)["booking"]
    conn.execute("UPDATE booking SET requester_employee_id = NULL WHERE id = ?", (b["id"],))
    conn.execute("UPDATE division SET is_active = 0")
    assert client.patch(f"/api/admin/bookings/{b['id']}", json={"destination": "Baru"}, headers=hdr(csrf)).status_code == 200
    other_div = conn.execute("INSERT INTO division (name) VALUES ('Divisi Uji')").lastrowid
    other_category = conn.execute("INSERT INTO destination_category (division_id, name) VALUES (?, 'Lain')", (other_div,)).lastrowid
    assert client.patch(f"/api/admin/bookings/{b['id']}", json={"division_id": other_div, "category_id": other_category}, headers=hdr(csrf)).status_code == 200
    assert error(client.patch(f"/api/admin/bookings/{b['id']}", json={"division_id": 999}, headers=hdr(csrf))) == (422, "division_invalid")
    off = make_driver(session, name="Off", vehicle_plate="B 3 A")
    client.patch(f"/api/admin/drivers/{off['id']}", json={"is_active": False}, headers=hdr(csrf))
    assert error(client.patch(f"/api/admin/bookings/{b['id']}", json={"driver_id": off["id"]}, headers=hdr(csrf))) == (422, "driver_inactive")
    assert error(client.patch(f"/api/admin/bookings/{b['id']}", json={"driver_id": 999}, headers=hdr(csrf))) == (404, "driver_not_found")
    client.patch(f"/api/admin/drivers/{driver['id']}", json={"is_active": False}, headers=hdr(csrf))
    assert client.patch(f"/api/admin/bookings/{b['id']}", json={"requester_name": "Rina"}, headers=hdr(csrf)).status_code == 200


def test_edit_driver_swap_returns_booking_to_pending_and_notifies_both(session, conn, driver, division_id, notifier):
    client, csrf = session
    new = make_driver(session, name="Baru", vehicle_plate="B 5 A")
    b = make_booking(session, driver["id"], division_id)["booking"]
    assert b["status"] == "terjadwal" and b["ack_at"] is not None
    assert error(client.patch(f"/api/admin/bookings/{b['id']}", json={"driver_id": new["id"]}, headers=hdr(csrf))) == (
        422, "driver_not_linked")
    link_driver(conn, new["id"], chat_id=7002)
    notifier.calls.clear()
    r = client.patch(f"/api/admin/bookings/{b['id']}", json={"driver_id": new["id"]}, headers=hdr(csrf)).json()
    assert r["booking"]["driver"]["id"] == new["id"] and r["warnings"] == []
    assert (r["booking"]["status"], r["booking"]["ack_at"]) == ("menunggu_konfirmasi", None)
    assert notifier.calls == [("booking_cancelled", b["id"], driver["id"]), ("booking_confirm_request", b["id"], new["id"]),
                              ("booking_updated", b["id"], new["id"])]
    done = make_booking(session, driver["id"], division_id, **{**RUNNING, "start_time": "08:00", "end_time": "09:00"})["booking"]
    client.post(f"/api/admin/bookings/{done['id']}/complete", headers=hdr(csrf))
    assert error(client.patch(f"/api/admin/bookings/{done['id']}", json={"driver_id": new["id"]}, headers=hdr(csrf))) == (
        409, "booking_completed")


def test_cancel_rules(session, conn, driver, division_id, notifier):
    client, csrf = session
    b = make_booking(session, driver["id"], division_id)["booking"]
    notifier.calls.clear()
    r = client.post(f"/api/admin/bookings/{b['id']}/cancel", headers=hdr(csrf))
    assert r.status_code == 200 and (r.json()["status"], r.json()["cancelled_at"]) == ("dibatalkan", "2026-11-23T10:00:00+07:00")
    assert notifier.kinds == ["booking_cancelled"]
    assert error(client.post(f"/api/admin/bookings/{b['id']}/cancel", headers=hdr(csrf))) == (409, "booking_not_active")
    done = make_booking(session, driver["id"], division_id, **RUNNING)["booking"]
    client.post(f"/api/admin/bookings/{done['id']}/complete", headers=hdr(csrf))
    assert error(client.post(f"/api/admin/bookings/{done['id']}/cancel", headers=hdr(csrf))) == (409, "booking_completed")
    assert client.get(f"/api/admin/bookings/{done['id']}").json()["status"] == "selesai"
    pend = conn.execute(
        "INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, status, "
        "created_by_admin_id, created_at, updated_at) VALUES (?, 'M', ?, 'T', 'per_jam', '2026-11-23T09:00:00Z', "
        "'2026-11-23T10:00:00Z', 'pending', 1, '2026-11-23T00:00:00Z', '2026-11-23T00:00:00Z')", (driver["id"], division_id)).lastrowid
    assert client.post(f"/api/admin/bookings/{pend}/cancel", headers=hdr(csrf)).status_code == 200
    assert client.post("/api/admin/bookings/999/cancel", headers=hdr(csrf)).status_code == 404
    actions = [r["action"] for r in audit_rows(conn)]
    assert actions.count("cancel") == 2


def test_complete_rules(session, conn, driver, division_id, notifier):
    client, csrf = session
    sched = make_booking(session, driver["id"], division_id)["booking"]
    assert error(client.post(f"/api/admin/bookings/{sched['id']}/complete", headers=hdr(csrf))) == (409, "booking_not_started")
    run = make_booking(session, driver["id"], division_id, **RUNNING)["booking"]
    notifier.calls.clear()
    r = client.post(f"/api/admin/bookings/{run['id']}/complete", headers=hdr(csrf))
    assert r.status_code == 200 and (r.json()["status"], r.json()["completed_at"]) == ("selesai", "2026-11-23T10:00:00+07:00")
    assert notifier.calls == [("booking_completed_by_admin", run["id"], driver["id"])] * 2
    row = audit_rows(conn)[-1]
    assert (row["action"], row["actor_type"], row["entity_id"]) == ("complete", "admin", run["id"])
    assert json.loads(row["changed_fields"]) == ["completed_at", "status"]
    assert error(client.post(f"/api/admin/bookings/{run['id']}/complete", headers=hdr(csrf))) == (409, "booking_not_active")
    gone = make_booking(session, driver["id"], division_id, **RUNNING)["booking"]
    client.post(f"/api/admin/bookings/{gone['id']}/cancel", headers=hdr(csrf))
    assert error(client.post(f"/api/admin/bookings/{gone['id']}/complete", headers=hdr(csrf))) == (409, "booking_not_active")
    pend = conn.execute(
        "INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, status, "
        "created_by_admin_id, created_at, updated_at) VALUES (?, 'M', ?, 'T', 'per_jam', '2026-11-23T01:00:00Z', "
        "'2026-11-23T02:00:00Z', 'pending', 1, '2026-11-23T00:00:00Z', '2026-11-23T00:00:00Z')", (driver["id"], division_id)).lastrowid
    assert error(client.post(f"/api/admin/bookings/{pend}/complete", headers=hdr(csrf))) == (409, "booking_not_active")
    assert error(client.post(f"/api/admin/bookings/{sched['id']}/complete", headers=hdr(csrf))) == (409, "booking_not_started")


def test_driver_state_follows_booking_lifecycle(session, driver, division_id):
    client, csrf = session

    def state():
        return client.get("/api/admin/drivers").json()["items"][0]["state"]

    assert state() == "standby"
    make_booking(session, driver["id"], division_id)
    assert state() == "standby"
    run = make_booking(session, driver["id"], division_id, **RUNNING)["booking"]
    assert state() == "sedang_jalan"
    client.patch(f"/api/admin/drivers/{driver['id']}", json={"is_on_leave": True}, headers=hdr(csrf))
    assert state() == "cuti"
    client.patch(f"/api/admin/drivers/{driver['id']}", json={"is_on_leave": False}, headers=hdr(csrf))
    client.post(f"/api/admin/bookings/{run['id']}/complete", headers=hdr(csrf))
    assert state() == "standby"


def test_every_mutation_has_exactly_one_audit_row_and_failures_none(session, conn, driver, division_id):
    client, csrf = session
    before = len(audit_rows(conn))
    assert error(post(session, booking_body(driver["id"], division_id, start_date="2026-11-01", end_date="2026-11-01"))) == (422, "start_in_past")
    assert client.post("/api/admin/bookings/999/cancel", headers=hdr(csrf)).status_code == 404
    assert len(audit_rows(conn)) == before
    b = make_booking(session, driver["id"], division_id)["booking"]
    client.patch(f"/api/admin/bookings/{b['id']}", json={"destination": "Y"}, headers=hdr(csrf))
    client.post(f"/api/admin/bookings/{b['id']}/cancel", headers=hdr(csrf))
    assert [r["action"] for r in audit_rows(conn)][before:] == ["create", "update", "cancel"]
    assert all(r["actor_label"] == "admin@example.test" and r["occurred_at"] for r in audit_rows(conn))


def test_audit_rolls_back_with_failed_change(conn, admin_id, clock, driver_row, division_id, notifier):
    class Boom:
        def enqueue(self, *a, **k):
            raise RuntimeError("hook gagal")

    data = {k: v for k, v in booking_body(driver_row, division_id).items()}
    from datetime import date, time

    data.update(start_date=date(2026, 11, 23), end_date=date(2026, 11, 23), start_time=time(14), end_time=time(16))
    with pytest.raises(RuntimeError):
        bookings.create(conn, Actor.admin(admin_id, "a@x"), clock(), Boom(), data)
    assert conn.execute("SELECT COUNT(*) FROM booking").fetchone()[0] == 0
    assert len(audit_rows(conn)) == 0


@pytest.fixture
def driver_row(conn):
    driver_id = conn.execute(
        "INSERT INTO driver (name, phone, vehicle_type, vehicle_plate, command_alias, created_at, updated_at) "
        "VALUES ('D', '081234567890', 'T', 'B 1', 'd', '2026-11-23T00:00:00Z', '2026-11-23T00:00:00Z')").lastrowid
    link_driver(conn, driver_id)
    return driver_id


def test_unknown_fields_and_extra_notify_driver_rejected(session, driver, division_id):
    assert post(session, {**booking_body(driver["id"], division_id), "notify_driver": False}).status_code == 422


def test_concurrent_complete_exactly_one_wins(settings, conn, admin_id, clock, driver_row, division_id, notifier):
    conn.execute(
        "INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, status, "
        "created_by_admin_id, created_at, updated_at) VALUES (?, 'M', ?, 'T', 'per_jam', '2026-11-23T01:00:00Z', "
        "'2026-11-23T05:00:00Z', 'active', ?, '2026-11-23T00:00:00Z', '2026-11-23T00:00:00Z')", (driver_row, division_id, admin_id))
    results, barrier = [], threading.Barrier(2)

    def worker():
        c = connect(settings.db_path)
        barrier.wait()
        try:
            bookings.complete(c, Actor.admin(admin_id, "a@x"), clock(), notifier, 1)
            results.append("ok")
        except Exception as exc:
            results.append(getattr(exc, "code", repr(exc)))
        finally:
            c.close()

    threads = [threading.Thread(target=worker) for _ in range(2)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(results) == ["booking_not_active", "ok"]
    assert [r["action"] for r in audit_rows(conn)] == ["complete"]


def test_concurrent_overlapping_creates_exactly_one_succeeds(settings, conn, admin_id, clock, driver_row, division_id, notifier):
    from datetime import date, time

    data = dict(driver_id=driver_row, requester_name="M", division_id=division_id, destination="T", notes=None,
                schedule_type="per_jam", start_date=date(2026, 11, 23), end_date=date(2026, 11, 23),
                start_time=time(14), end_time=time(16))
    results, barrier = [], threading.Barrier(8)

    def worker():
        c = connect(settings.db_path)
        barrier.wait()
        try:
            results.append(bookings.create(c, Actor.admin(admin_id, "a@x"), clock(), notifier, data)["booking"]["id"])
        except Exception as exc:
            results.append(getattr(exc, "code", repr(exc)))
        finally:
            c.close()

    threads = [threading.Thread(target=worker) for _ in range(8)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(results, key=str) == [1] + ["booking_overlap"] * 7
    assert len(audit_rows(conn)) == 1


def test_list_newest_first_for_riwayat_and_total_for_paging(session, driver, division_id):
    client, _ = session
    ids = [
        make_booking(session, driver["id"], division_id, start_time=f"{h:02}:00", end_time=f"{h + 1:02}:00")["booking"]["id"]
        for h in (11, 13, 15)
    ]
    asc = client.get("/api/admin/bookings", params={"date": "2026-11-23"}).json()
    desc = client.get("/api/admin/bookings", params={"date": "2026-11-23", "order": "desc"}).json()
    assert [i["id"] for i in asc["items"]] == ids and [i["id"] for i in desc["items"]] == ids[::-1]
    page = client.get("/api/admin/bookings", params={"date": "2026-11-23", "order": "desc", "page": 2, "page_size": 2}).json()
    assert (page["total"], page["page"], page["page_size"], [i["id"] for i in page["items"]]) == (3, 2, 2, ids[:1])
    assert client.get("/api/admin/bookings", params={"order": "naik"}).status_code == 422



def test_work_hours_endpoint_matches_full_day_rule(session, client):
    admin, _ = session
    for day, end in (("2026-11-23", "16:30"), ("2026-11-27", "17:00"), ("2026-11-28", "16:30"), ("2026-11-29", "16:30")):
        r = admin.get("/api/admin/work-hours", params={"date": day})
        assert r.status_code == 200 and r.json() == {"date": day, "start": "07:30", "end": end}
    assert admin.get("/api/admin/work-hours", params={"date": "1999-01-01"}).status_code == 422
    assert admin.get("/api/admin/work-hours").status_code == 422
    assert client.get("/api/employee/work-hours", params={"date": "2026-11-23"}).status_code == 403


@pytest.mark.parametrize("start", ["00:00", "00:30"])
def test_jam_mulai_sebelum_0100_ditolak(session, driver, division_id, start):
    client, csrf = session
    body = booking_body(driver["id"], division_id, start_time=start, end_time="03:00")
    r = client.post("/api/admin/bookings", json=body, headers=hdr(csrf))
    assert r.status_code == 422 and r.json()["error"]["message"] == "Jam mulai paling awal 01:00."


def test_jam_mulai_0100_diterima_dan_lintas_tengah_malam_tetap_jalan(session, driver, division_id):
    client, csrf = session
    ok = make_booking(session, driver["id"], division_id, start_time="01:00", end_time="02:00")["booking"]
    assert ok["start_at"] == "2026-11-23T01:00:00+07:00"
    over = make_booking(session, driver["id"], division_id, start_date="2026-11-24", end_date="2026-11-24",
                        start_time="22:00", end_time="24:00")["booking"]
    assert over["end_at"] == "2026-11-25T00:00:00+07:00"
    bad = booking_body(driver["id"], division_id, start_date="2026-11-26", end_date="2026-11-27", start_time=None,
                       end_time=None, day_slots=[
                           {"date": "2026-11-26", "start_time": "00:30", "end_time": "02:00"},
                           {"date": "2026-11-27", "start_time": "08:00", "end_time": "10:00"}])
    r = client.post("/api/admin/bookings", json=bad, headers=hdr(csrf))
    assert r.status_code == 422 and r.json()["error"]["message"] == "Jam mulai paling awal 01:00."


@pytest.mark.parametrize("field,value", [("start_time", "09:00:30"), ("start_time", "09:15"), ("end_time", "11:45"),
                                         ("end_time", "11:00:00")])
def test_jam_hanya_hhmm_menit_00_atau_30(session, driver, division_id, field, value):
    client, csrf = session
    body = booking_body(driver["id"], division_id, start_time="09:00", end_time="11:00")
    body[field] = value
    r = client.post("/api/admin/bookings", json=body, headers=hdr(csrf))
    assert r.status_code == 422 and r.json()["error"]["details"][0]["field"] == field


def _legacy(conn, driver, division_id, status, start="2026-11-23T08:15:00Z", end="2026-11-23T09:45:00Z"):
    return conn.execute(
        "INSERT INTO booking (driver_id, requester_name, division_id, destination, schedule_type, start_at, end_at, status, "
        "created_by_admin_id, created_at, updated_at) VALUES (?, 'M', ?, 'T', 'per_jam', ?, ?, ?, 1, "
        "'2026-11-23T00:00:00Z', '2026-11-23T00:00:00Z')", (driver["id"], division_id, start, end, status)).lastrowid


def test_pesanan_lama_menit_ganjil_diubah_tanpa_menyentuh_jam(session, conn, driver, division_id):
    client, csrf = session
    legacy = _legacy(conn, driver, division_id, "pending", "2026-11-23T10:15:00Z", "2026-11-23T11:45:00Z")  # 17:15-18:45 WIB

    def patch(body):
        return client.patch(f"/api/admin/bookings/{legacy}", json=body, headers=hdr(csrf))

    assert patch({"destination": "Baru", "notes": "x"}).status_code == 200
    assert patch({"start_time": "17:15", "end_time": "19:00"}).status_code == 200  # jam mulai lama dikirim ulang
    assert patch({"start_time": "17:20"}).status_code == 422  # jam yang benar-benar diubah kena aturan
    q = {"driver_id": driver["id"], "start_date": "2026-11-23", "end_date": "2026-11-23", "start_time": "17:15",
         "end_time": "19:00"}
    assert client.get("/api/admin/bookings/overlap-check", params={**q, "exclude_booking_id": legacy}).status_code == 200
    assert client.get("/api/admin/bookings/overlap-check", params={**q, "start_time": "17:20"}).status_code == 422


def test_riwayat_baru_boleh_menit_ganjil(session, conn, driver, division_id):
    client, csrf = session
    body = booking_body(driver["id"], division_id, start_date="2026-11-22", end_date="2026-11-22", start_time="09:10",
                        end_time="10:42", status="selesai")
    body["category_id"] = division_id.category_id
    r = client.post("/api/admin/history", json=body, headers=hdr(csrf))
    assert r.status_code == 201, r.text
