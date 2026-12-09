from datetime import date, time
from typing import Annotated, Literal, Optional

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, BeforeValidator, ConfigDict, Field, StringConstraints

from .. import bookings, divisions, export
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
# "24:00" hanya sah sebagai jam selesai (PRD 20 V3); diteruskan sebagai time.max.
EndTime = Annotated[Optional[time], BeforeValidator(lambda v: time.max if v == "24:00" else v)]
SortKey = Literal[tuple(bookings.SORT_KEYS)]
CancelReason = Annotated[
    Optional[Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)]], BeforeValidator(_blank_to_none)
]


class DaySlot(BaseModel):
    """Jam satu hari pada pesanan lintas hari (PRD 17 S4)."""
    model_config = ConfigDict(extra="forbid")
    date: date
    start_time: time
    end_time: EndTime = None  # kosong: hari itu belum ada jam selesai, tidak memblokir (PRD 18 T3)


DaySlots = Annotated[Optional[list[DaySlot]], Field(default=None, max_length=366)]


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
    end_time: EndTime = None
    day_slots: DaySlots = None


class BatchItem(BaseModel):
    """Satu tanggal pada pengiriman multi-tanggal (PRD 19 U6). Tanpa `end_time`: Sampai Selesai."""
    model_config = ConfigDict(extra="forbid")
    date: date
    driver_id: int
    destination: Destination
    category_id: int
    location_id: Optional[int] = None
    notes: Notes = None
    schedule_type: ScheduleType
    start_time: Optional[time] = None
    end_time: EndTime = None


BatchItems = Annotated[list[BatchItem], Field(min_length=1, max_length=31)]


class BookingBatchIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    requester_employee_id: int
    requester_name: Optional[Requester] = None
    division_id: Optional[int] = None
    items: BatchItems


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
    end_time: EndTime = None
    day_slots: DaySlots = None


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


class HistoryIn(BookingIn):
    category_id: int
    requester_employee_id: Optional[int] = None
    status: Literal["selesai", "dibatalkan"]
    cancel_reason: CancelReason = None


class HistoryPatch(BookingPatch):
    status: Literal["selesai", "dibatalkan"] = None
    cancel_reason: CancelReason = None


class DivisionIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=100)


class DivisionPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str = Field(default=None, min_length=1, max_length=100)
    is_active: bool = None


@router.get("/divisions")
def list_divisions(include_inactive: bool = False, conn=Depends(get_conn)):
    return {"items": divisions.list_all(conn) if include_inactive else divisions.list_active(conn)}


@router.post("/divisions", status_code=201)
def create_division(body: DivisionIn, conn=Depends(get_conn)):
    return divisions.create(conn, body.name)


@router.patch("/divisions/{division_id}")
def update_division(division_id: int, body: DivisionPatch, conn=Depends(get_conn)):
    return divisions.update(conn, division_id, body.model_dump(exclude_unset=True))


@router.delete("/divisions/{division_id}")
def delete_division(division_id: int, conn=Depends(get_conn)):
    return divisions.delete(conn, division_id)


@router.get("/history/export")
def export_history(month: str = Query(pattern=r"^\d{4}-(0[1-9]|1[0-2])$"), driver_id: Optional[int] = None,
                   conn=Depends(get_conn), now=Depends(get_now)):
    first = date(int(month[:4]), int(month[5:]), 1)
    bookings.check_date(first, "month")
    return Response(content=export.month_workbook(conn, now, first, driver_id),
                    media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="riwayat-{month}.xlsx"'})


@router.post("/history", status_code=201)
def create_history(body: HistoryIn, conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_admin)):
    return bookings.history_create(conn, _actor(session), now, _resolve_requester(conn, body.model_dump(), creating=True))


@router.patch("/history/{booking_id}")
def update_history(booking_id: int, body: HistoryPatch, conn=Depends(get_conn), now=Depends(get_now),
                   session=Depends(require_admin)):
    changes = body.model_dump(exclude_unset=True)
    current = conn.execute("SELECT requester_employee_id FROM booking WHERE id = ?", (booking_id,)).fetchone()
    if current and changes.get("requester_employee_id") == current[0] is not None:
        # Pemesan tidak diganti: nama dan divisi lama tetap, juga bila pegawainya sudah dihapus atau nonaktif.
        for key in ("requester_employee_id", "requester_name", "division_id"):
            changes.pop(key, None)
    changes = _resolve_requester(conn, changes)
    return bookings.history_update(conn, _actor(session), now, booking_id, changes)


@router.delete("/history/{booking_id}", status_code=204)
def delete_history(booking_id: int, conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_admin)):
    bookings.history_delete(conn, _actor(session), now, booking_id)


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
    sort: SortKey = "date",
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
    return bookings.list_page(conn, now, day_from, day_to, driver_id, status, page, page_size, order == "desc", sort=sort)


@router.get("/bookings/overlap-check")
def overlap_check(
    driver_id: int,
    start_date: date,
    end_date: Optional[date] = None,
    start_time: Optional[time] = None,
    end_time: EndTime = None,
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


@router.post("/bookings/batch", status_code=201)
def create_booking_batch(body: BookingBatchIn, conn=Depends(get_conn), now=Depends(get_now),
                         notifier=Depends(get_notifier), session=Depends(require_admin)):
    data = body.model_dump()
    items = data.pop("items")
    common = _resolve_requester(conn, data, creating=True)
    return {"items": bookings.create_batch(conn, _actor(session), now, notifier, common, items)}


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
