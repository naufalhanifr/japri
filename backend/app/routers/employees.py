from datetime import date, time
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field

from .. import auth, bookings, destination_catalog, divisions, employee_import
from ..audit import Actor
from ..deps import client_ip, get_conn, get_notifier, get_now, get_settings, require_admin, require_employee, require_employee_ready
from ..errors import AppError
from ..timeutil import wib_date
from .bookings import Destination, Notes

admin_router = APIRouter()
employee_router = APIRouter(prefix="/api/employee")


class EmployeeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=3, max_length=254)
    display_name: str = Field(min_length=1, max_length=100)
    division_id: int
    temporary_password: str = Field(min_length=12, max_length=1024)


class LoginIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=1024)


class PasswordIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=12, max_length=1024)


class EmployeeBookingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    driver_id: int
    destination: Destination
    category_id: int
    location_id: Optional[int] = None
    notes: Notes = None
    schedule_type: Literal["per_jam", "full_day"]
    start_date: date
    end_date: Optional[date] = None
    start_time: Optional[time] = None
    end_time: Optional[time] = None


class EmployeeBookingPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    driver_id: int = None
    destination: Destination = None
    category_id: int = None
    location_id: Optional[int] = None
    notes: Notes = None
    schedule_type: Literal["per_jam", "full_day"] = None
    start_date: date = None
    end_date: Optional[date] = None
    start_time: time = None
    end_time: Optional[time] = None


def _body(identity):
    return {"id": identity.id, "email": identity.email, "display_name": identity.display_name,
            "division_id": identity.division_id, "must_change_password": identity.must_change_password}


@admin_router.post("/employees", status_code=201)
def create_employee(body: EmployeeIn, conn=Depends(get_conn), now=Depends(get_now),
                    session=Depends(require_admin)):
    return auth.create_employee(conn, body.email, body.display_name, body.temporary_password, body.division_id, now)


@admin_router.get("/employees")
def list_employees(conn=Depends(get_conn), session=Depends(require_admin)):
    rows = conn.execute(
        "SELECT id, email, display_name, division_id, is_active, must_change_password "
        "FROM admin WHERE role = 'employee' ORDER BY display_name, id"
    ).fetchall()
    return {"items": [{**dict(row), "is_active": bool(row["is_active"]),
                        "must_change_password": bool(row["must_change_password"])} for row in rows]}


@admin_router.get("/employees/import-template")
def import_template(session=Depends(require_admin)):
    return Response(content=employee_import.template(),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": 'attachment; filename="pegawai.xlsx"', "Cache-Control": "no-store"})


@admin_router.post("/employees/import")
async def import_employees(request: Request, conn=Depends(get_conn), now=Depends(get_now),
                           session=Depends(require_admin)):
    data = bytearray()
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > employee_import.MAX_BYTES:
            raise AppError(422, "import_file_invalid", "File Excel terlalu besar.")
    result = await run_in_threadpool(employee_import.import_file, conn, bytes(data), now)
    return result


@employee_router.post("/login")
def login(body: LoginIn, request: Request, response: Response, conn=Depends(get_conn),
          settings=Depends(get_settings), now=Depends(get_now)):
    identity, token, csrf = auth.login(
        conn, settings, body.email, body.password, client_ip(request, settings), request.headers.get("user-agent"),
        now, role="employee",
    )
    response.set_cookie(auth.COOKIE_NAME, token, max_age=settings.session_ttl_minutes * 60, path="/",
                        httponly=True, secure=settings.cookie_secure, samesite="lax")
    response.headers["Cache-Control"] = "no-store"
    return {"employee": _body(identity), "csrf_token": csrf}


@employee_router.get("/me")
def me(response: Response, session=Depends(require_employee_ready)):
    response.headers["Cache-Control"] = "no-store"
    return {"employee": _body(session.admin), "csrf_token": session.csrf_token}


@employee_router.post("/change-password", status_code=204)
def change_password(body: PasswordIn, response: Response, conn=Depends(get_conn), settings=Depends(get_settings),
                    session=Depends(require_employee)):
    auth.change_employee_password(conn, session.admin.id, body.current_password, body.new_password)
    response.delete_cookie(auth.COOKIE_NAME, path="/", httponly=True, secure=settings.cookie_secure, samesite="lax")
    response.headers["Cache-Control"] = "no-store"


@employee_router.post("/logout", status_code=204)
def logout(response: Response, conn=Depends(get_conn), settings=Depends(get_settings),
           session=Depends(require_employee)):
    auth.end_session(conn, session.token_hash)
    response.delete_cookie(auth.COOKIE_NAME, path="/", httponly=True, secure=settings.cookie_secure, samesite="lax")


@employee_router.get("/drivers")
def drivers(response: Response, conn=Depends(get_conn), session=Depends(require_employee_ready)):
    response.headers["Cache-Control"] = "no-store"
    rows = conn.execute(
        "SELECT id, name, phone, vehicle_type, vehicle_plate FROM driver WHERE is_active = 1 ORDER BY name, id"
    ).fetchall()
    return {"items": [dict(row) for row in rows]}


def _employee_actor(session):
    return Actor.admin(session.admin.id, f"pegawai:{session.admin.email}")


def _booking_view(data):
    result = dict(data)
    result.pop("cancel_reason", None)
    return result


@employee_router.get("/divisions")
def list_divisions(conn=Depends(get_conn), session=Depends(require_employee_ready)):
    return {"items": [item for item in divisions.list_active(conn) if item["id"] == session.admin.division_id]}


@employee_router.get("/destination-options/{kind}")
def list_options(kind: Literal["category", "location"], conn=Depends(get_conn),
                 session=Depends(require_employee_ready)):
    return destination_catalog.list_items(conn, kind, session.admin.division_id)


@employee_router.post("/destination-options/{kind}", status_code=201)
def create_option(kind: Literal["category", "location"], body: dict, conn=Depends(get_conn),
                  session=Depends(require_employee_ready)):
    if set(body) != {"name"} or not isinstance(body["name"], str):
        raise AppError(422, "validation_error", "Nama pilihan tujuan wajib diisi.")
    return destination_catalog.create(conn, kind, session.admin.division_id, body["name"])


@employee_router.get("/bookings")
def list_bookings(from_: Optional[date] = Query(None, alias="from"), to: Optional[date] = None,
                  page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                  conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_employee_ready)):
    if (from_ is None) != (to is None):
        raise AppError(422, "validation_error", "Isi from dan to sekaligus.")
    day = wib_date(now)
    bookings.check_date(from_ or day, "from")
    bookings.check_date(to or day, "to")
    result = bookings.list_page(conn, now, from_ or day, to or day, None, None, page, page_size)
    result["items"] = [_booking_view(item) for item in result["items"]]
    return result


@employee_router.get("/bookings/{booking_id}")
def get_booking(booking_id: int, conn=Depends(get_conn), now=Depends(get_now),
                session=Depends(require_employee_ready)):
    return _booking_view(bookings.get(conn, now, booking_id))


@employee_router.post("/bookings", status_code=201)
def create_booking(body: EmployeeBookingIn, conn=Depends(get_conn), now=Depends(get_now),
                   notifier=Depends(get_notifier),
                   settings=Depends(get_settings), session=Depends(require_employee_ready)):
    data = body.model_dump()
    data.update(requester_employee_id=session.admin.id, requester_name=session.admin.display_name,
                division_id=session.admin.division_id)
    result = bookings.create(conn, _employee_actor(session), now, notifier, data, work=bookings.work_hours(settings))
    result["booking"] = _booking_view(result["booking"])
    return result


@employee_router.patch("/bookings/{booking_id}")
def update_booking(booking_id: int, body: EmployeeBookingPatch, conn=Depends(get_conn), now=Depends(get_now),
                   notifier=Depends(get_notifier),
                   settings=Depends(get_settings), session=Depends(require_employee_ready)):
    result = bookings.update(conn, _employee_actor(session), now, notifier, booking_id,
                           body.model_dump(exclude_unset=True), work=bookings.work_hours(settings),
                           owner_employee_id=session.admin.id)
    result["booking"] = _booking_view(result["booking"])
    return result


@employee_router.post("/bookings/{booking_id}/cancel")
def cancel_booking(booking_id: int, conn=Depends(get_conn), now=Depends(get_now),
                   notifier=Depends(get_notifier),
                   session=Depends(require_employee_ready)):
    return _booking_view(bookings.cancel(conn, _employee_actor(session), now, notifier, booking_id,
                                       owner_employee_id=session.admin.id))


@employee_router.post("/bookings/{booking_id}/complete")
def complete_booking(booking_id: int, conn=Depends(get_conn), now=Depends(get_now),
                     notifier=Depends(get_notifier), session=Depends(require_employee_ready)):
    return _booking_view(bookings.complete(conn, _employee_actor(session), now, notifier, booking_id,
                                         owner_employee_id=session.admin.id))
