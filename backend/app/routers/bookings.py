from datetime import date, time
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, BeforeValidator, ConfigDict, StringConstraints

from .. import bookings, divisions
from ..audit import Actor
from ..deps import get_conn, get_notifier, get_now, get_settings, require_admin
from ..errors import AppError
from ..timeutil import wib_date

router = APIRouter()


def _blank_to_none(value):
    if isinstance(value, str) and not value.strip():
        return None
    return value


Requester = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Destination = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
Notes = Annotated[
    Optional[Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]], BeforeValidator(_blank_to_none)
]
ScheduleType = Literal["per_jam", "full_day"]


class BookingIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    driver_id: int
    requester_employee_id: int
    requester_name: Optional[Requester] = None
    division_id: Optional[int] = None
    destination: Destination
    category_id: int
    location_id: Optional[int] = None
    notes: Notes = None
    schedule_type: ScheduleType
    start_date: date
    end_date: Optional[date] = None
    start_time: Optional[time] = None
    end_time: Optional[time] = None


class BookingPatch(BaseModel):
    """Field parsial: yang tidak dikirim tidak berubah. Hanya `notes`, `end_date`, dan `end_time` yang boleh null."""

    model_config = ConfigDict(extra="forbid")
    driver_id: int = None
    requester_employee_id: Optional[int] = None
    requester_name: Requester = None
    division_id: int = None
    destination: Destination = None
    category_id: int = None
    location_id: Optional[int] = None
    notes: Notes = None
    schedule_type: ScheduleType = None
    start_date: date = None
    end_date: Optional[date] = None
    start_time: time = None
    end_time: Optional[time] = None


def _actor(session):
    return Actor.admin(session.admin.id, session.admin.email)


def _resolve_requester(conn, data, *, creating=False):
    employee_id = data.get("requester_employee_id")
    if employee_id is None:
        if creating and (data.get("requester_name") is None or data.get("division_id") is None):
            raise AppError(422, "validation_error", "Pemesan dan divisi wajib diisi.")
        return data
    row = conn.execute(
        "SELECT display_name, division_id FROM admin WHERE id = ? AND role = 'employee' AND is_active = 1",
        (employee_id,),
    ).fetchone()
    if row is None:
        raise AppError(422, "employee_invalid", "Pegawai pemesan tidak tersedia.",
                       [{"field": "requester_employee_id", "reason": "employee_invalid"}])
    return {**data, "requester_name": row["display_name"], "division_id": row["division_id"]}


@router.get("/divisions")
def list_divisions(conn=Depends(get_conn)):
    return {"items": divisions.list_active(conn)}


@router.get("/bookings")
def list_bookings(
    date_: Optional[date] = Query(None, alias="date"),
    from_: Optional[date] = Query(None, alias="from"),
    to: Optional[date] = None,
    driver_id: Optional[int] = None,
    status: Optional[list[Literal[tuple(bookings.STATUS_LABELS)]]] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    order: Literal["asc", "desc"] = "asc",
    conn=Depends(get_conn),
    now=Depends(get_now),
):
    if date_ is not None:
        bookings.check_date(date_, "date")
        day_from = day_to = date_
    elif from_ is not None and to is not None:
        bookings.check_date(from_, "from")
        bookings.check_date(to, "to")
        day_from, day_to = from_, to
    elif from_ is None and to is None:
        day_from = day_to = wib_date(now)
    else:
        raise AppError(422, "validation_error", "Isi from dan to sekaligus.")
    return bookings.list_page(conn, now, day_from, day_to, driver_id, status, page, page_size, order == "desc")


@router.get("/bookings/overlap-check")
def overlap_check(
    driver_id: int,
    start_date: date,
    end_date: Optional[date] = None,
    start_time: Optional[time] = None,
    end_time: Optional[time] = None,
    schedule_type: ScheduleType = "per_jam",
    exclude_booking_id: Optional[int] = None,
    conn=Depends(get_conn),
    now=Depends(get_now),
    settings=Depends(get_settings),
):
    start_at, end_at = bookings.span(
        start_date, start_time, end_date, end_time, schedule_type
    )
    return bookings.overlap_check(conn, now, driver_id, start_at, end_at, exclude_booking_id)


@router.get("/bookings/{booking_id}")
def get_booking(booking_id: int, conn=Depends(get_conn), now=Depends(get_now)):
    return bookings.get(conn, now, booking_id)


@router.post("/bookings", status_code=201)
def create_booking(
    body: BookingIn,
    conn=Depends(get_conn),
    now=Depends(get_now),
    notifier=Depends(get_notifier),
    session=Depends(require_admin),
    settings=Depends(get_settings),
):
    return bookings.create(
        conn, _actor(session), now, notifier, _resolve_requester(conn, body.model_dump(), creating=True),
    )


@router.get("/work-hours")
def get_work_hours(date_: date = Query(alias="date"), session=Depends(require_admin)):
    return bookings.work_hours_view(date_)


@router.patch("/bookings/{booking_id}")
def update_booking(
    booking_id: int,
    body: BookingPatch,
    conn=Depends(get_conn),
    now=Depends(get_now),
    notifier=Depends(get_notifier),
    session=Depends(require_admin),
    settings=Depends(get_settings),
):
    changes = body.model_dump(exclude_unset=True)
    if "requester_employee_id" in changes and changes["requester_employee_id"] is None:
        raise AppError(422, "employee_invalid", "Pegawai pemesan wajib diisi.")
    return bookings.update(
        conn, _actor(session), now, notifier, booking_id,
        _resolve_requester(conn, changes),
    )


@router.post("/bookings/{booking_id}/cancel")
def cancel_booking(
    booking_id: int,
    conn=Depends(get_conn),
    now=Depends(get_now),
    notifier=Depends(get_notifier),
    session=Depends(require_admin),
):
    return bookings.cancel(conn, _actor(session), now, notifier, booking_id)


@router.post("/bookings/{booking_id}/complete")
def complete_booking(
    booking_id: int,
    conn=Depends(get_conn),
    now=Depends(get_now),
    notifier=Depends(get_notifier),
    session=Depends(require_admin),
):
    return bookings.complete(conn, _actor(session), now, notifier, booking_id)
