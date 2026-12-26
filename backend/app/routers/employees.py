from datetime import date
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .. import auth, bookings, destination_catalog, divisions
from ..audit import Actor
from ..deps import client_ip, get_conn, get_notifier, get_now, get_settings, require_employee, require_employee_ready
from ..drivers import chat_url
from ..errors import AppError
from ..timeutil import wib_date
from .bookings import BatchItems, DaySlots, Destination, EndTime, Notes, SortKey, StartTime
from .drivers import grab_contact_body, grab_contact_redirect

employee_router = APIRouter(prefix="/api/employee")


class LoginIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    identifier: Optional[str] = Field(default=None, min_length=1, max_length=254)
    email: Optional[str] = Field(default=None, min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=1024)


class PasswordIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=8, max_length=1024)


class CategoryIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=100)


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: str = Field(default=None, min_length=1, max_length=100)
    npp: str = Field(default=None, min_length=3, max_length=20)

    @model_validator(mode="before")
    @classmethod
    def reject_null(cls, value):
        if isinstance(value, dict) and any(item is None for item in value.values()):
            raise ValueError("Field tidak boleh null.")
        return value


class EmployeeBatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: BatchItems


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
    start_time: Optional[StartTime] = None
    end_time: EndTime = None
    day_slots: DaySlots = None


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
    start_time: StartTime = None
    end_time: EndTime = None
    day_slots: DaySlots = None


def _body(identity):
    return {"id": identity.id, "npp": identity.npp, "display_name": identity.display_name,
            "division_id": identity.division_id, "must_change_password": identity.must_change_password}


@employee_router.post("/login")
def login(body: LoginIn, request: Request, response: Response, conn=Depends(get_conn),
          settings=Depends(get_settings), now=Depends(get_now)):
    if bool(body.identifier) == bool(body.email):
        raise AppError(422, "validation_error", "Isi identifier atau email.")
    identity, token, csrf = auth.login(
        conn, settings, body.identifier or body.email, body.password, client_ip(request, settings), request.headers.get("user-agent"),
        now, role="employee",
    )
    response.set_cookie(auth.COOKIE_NAME, token, max_age=settings.session_ttl_minutes * 60, path="/",
                        httponly=True, secure=settings.cookie_secure, samesite="lax")
    response.headers["Cache-Control"] = "no-store"
    return {"employee": _body(identity), "csrf_token": csrf}


@employee_router.get("/me")
def me(response: Response, session=Depends(require_employee)):  # 200 dengan must_change_password, bukan 403 (JAPRI-212 F6)
    response.headers["Cache-Control"] = "no-store"
    return {"employee": _body(session.admin), "csrf_token": session.csrf_token}


@employee_router.patch("/profile")
def update_profile(body: ProfilePatch, conn=Depends(get_conn), now=Depends(get_now),
                   session=Depends(require_employee_ready)):
    return {"employee": auth.update_employee(conn, session.admin.id, body.model_dump(exclude_unset=True),
                                              Actor.employee(session.admin.id, f"pegawai:{session.admin.npp}"), now)}


@employee_router.post("/change-password", status_code=204)
def change_password(body: PasswordIn, response: Response, conn=Depends(get_conn), settings=Depends(get_settings),
                    now=Depends(get_now), session=Depends(require_employee)):
    auth.change_employee_password(conn, session.admin.id, body.current_password, body.new_password,
                                  Actor.employee(session.admin.id, f"pegawai:{session.admin.npp}"), now)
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
        "SELECT d.id, d.name, d.vehicle_type, d.vehicle_plate, l.driver_id IS NOT NULL AS linked "
        "FROM driver d LEFT JOIN driver_telegram_link l ON l.driver_id = d.id WHERE d.is_active = 1 ORDER BY d.name, d.id"
    ).fetchall()
    return {"items": [{**row, "linked": bool(row["linked"])} for row in rows]}


def _employee_actor(session):
    return Actor.admin(session.admin.id, f"pegawai:{session.admin.npp}")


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


@employee_router.post("/destination-options/category")
def create_category(body: CategoryIn, response: Response, conn=Depends(get_conn),
                    session=Depends(require_employee_ready)):
    item, created = destination_catalog.create_category_once(conn, session.admin.division_id, body.name)
    response.status_code = 201 if created else 200
    return item


@employee_router.get("/drivers/{driver_id}/chat", status_code=302)
def chat_driver(driver_id: int, conn=Depends(get_conn), session=Depends(require_employee_ready)):
    return RedirectResponse(chat_url(conn, driver_id), 302, headers={"Cache-Control": "no-store"})


@employee_router.get("/grab-contact")
def grab_contact(conn=Depends(get_conn), session=Depends(require_employee_ready)):
    return grab_contact_body(conn)


@employee_router.get("/grab-contact/chat", status_code=302)
def chat_grab_contact(conn=Depends(get_conn), session=Depends(require_employee_ready)):
    return grab_contact_redirect(conn)


@employee_router.get("/work-hours")
def get_work_hours(date_: date = Query(alias="date"), session=Depends(require_employee_ready)):
    return bookings.work_hours_view(date_)


@employee_router.get("/bookings")
def list_bookings(from_: Optional[date] = Query(None, alias="from"), to: Optional[date] = None,
                  page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                  order: Literal["asc", "desc"] = "asc",
                  sort: SortKey = "date",
                  conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_employee_ready)):
    if (from_ is None) != (to is None):
        raise AppError(422, "validation_error", "Isi from dan to sekaligus.")
    day = wib_date(now)
    bookings.check_date(from_ or day, "from")
    bookings.check_date(to or day, "to")
    result = bookings.list_page(conn, now, from_ or day, to or day, None, None, page, page_size,
                                newest_first=order == "desc", owner_employee_id=session.admin.id,
                                sort=sort)
    result["items"] = [_booking_view(item) for item in result["items"]]
    return result


@employee_router.get("/bookings/{booking_id}")
def get_booking(booking_id: int, conn=Depends(get_conn), now=Depends(get_now),
                session=Depends(require_employee_ready)):
    booking = bookings.get(conn, now, booking_id)
    if booking["requester_employee_id"] != session.admin.id:
        raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
    return _booking_view(booking)


@employee_router.post("/bookings", status_code=201)
def create_booking(body: EmployeeBookingIn, conn=Depends(get_conn), now=Depends(get_now),
                   notifier=Depends(get_notifier),
                   settings=Depends(get_settings), session=Depends(require_employee_ready)):
    data = {**body.model_dump(), **_requester(session)}
    result = bookings.create(conn, _employee_actor(session), now, notifier, data)
    result["booking"] = _booking_view(result["booking"])
    return result


def _requester(session):
    return {"requester_employee_id": session.admin.id, "requester_name": session.admin.display_name,
            "division_id": session.admin.division_id}


@employee_router.post("/bookings/batch", status_code=201)
def create_booking_batch(body: EmployeeBatchIn, conn=Depends(get_conn), now=Depends(get_now),
                         notifier=Depends(get_notifier), session=Depends(require_employee_ready)):
    results = bookings.create_batch(conn, _employee_actor(session), now, notifier, _requester(session),
                                    body.model_dump()["items"])
    return {"items": [{**r, "booking": _booking_view(r["booking"])} for r in results]}


@employee_router.patch("/bookings/{booking_id}")
def update_booking(booking_id: int, body: EmployeeBookingPatch, conn=Depends(get_conn), now=Depends(get_now),
                   notifier=Depends(get_notifier),
                   settings=Depends(get_settings), session=Depends(require_employee_ready)):
    result = bookings.update(conn, _employee_actor(session), now, notifier, booking_id,
                           body.model_dump(exclude_unset=True),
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
