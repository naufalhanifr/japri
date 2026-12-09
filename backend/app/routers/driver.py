"""Akun driver (PRD 19 U1): hanya melihat pesanan miliknya dan mengganti sandi. Tanpa nomor telepon dan tanpa NPP."""

from datetime import date
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, ConfigDict, Field

from .. import auth, bookings
from ..audit import Actor
from ..deps import get_conn, get_now, get_settings, require_driver, require_driver_ready
from ..errors import AppError
from ..timeutil import wib_date
from .bookings import SortKey

driver_router = APIRouter(prefix="/api/driver")

# Daftar izin, bukan daftar buang: field baru di bookings.view tidak otomatis sampai ke driver.
_BOOKING_FIELDS = ("id", "requester_name", "division", "destination", "category_name", "notes", "schedule_type",
                   "day_slots", "start_at", "end_at", "status", "status_label", "ack_at", "completed_at",
                   "cancelled_at", "cancelled_by", "cancel_reason")
_ROW_FIELDS = ("row_date", "row_start_at", "row_end_at")  # hanya di daftar (PRD 20 V5)


class PasswordIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=8, max_length=1024)


def _booking_view(data):
    return {key: data[key] for key in _BOOKING_FIELDS}


@driver_router.get("/me")
def me(conn=Depends(get_conn), session=Depends(require_driver)):
    row = conn.execute("SELECT name, vehicle_type, vehicle_plate FROM driver WHERE id = ?", (session.driver.id,)).fetchone()
    return {"driver": {"id": session.driver.id, "display_name": row["name"], "vehicle_type": row["vehicle_type"],
                       "vehicle_plate": row["vehicle_plate"],
                       "must_change_password": session.driver.must_change_password},
            "csrf_token": session.csrf_token}


def _clear_cookie(response, settings):
    response.delete_cookie(auth.COOKIE_NAME, path="/", httponly=True, secure=settings.cookie_secure, samesite="lax")


@driver_router.post("/change-password", status_code=204)
def change_password(body: PasswordIn, response: Response, conn=Depends(get_conn), settings=Depends(get_settings),
                    now=Depends(get_now), session=Depends(require_driver)):
    auth.change_driver_password(conn, session.driver.id, body.current_password, body.new_password,
                                Actor.driver(session.driver.id, session.driver.display_name), now)
    _clear_cookie(response, settings)


@driver_router.post("/logout", status_code=204)
def logout(response: Response, conn=Depends(get_conn), settings=Depends(get_settings),
           session=Depends(require_driver)):
    auth.end_driver_session(conn, session.token_hash)
    _clear_cookie(response, settings)


@driver_router.get("/bookings")
def list_bookings(from_: Optional[date] = Query(None, alias="from"), to: Optional[date] = None,
                  page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                  order: Literal["asc", "desc"] = "asc",
                  sort: SortKey = "date",
                  conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_driver_ready)):
    if (from_ is None) != (to is None):
        raise AppError(422, "validation_error", "Isi from dan to sekaligus.")
    day = wib_date(now)
    bookings.check_date(from_ or day, "from")
    bookings.check_date(to or day, "to")
    result = bookings.list_page(conn, now, from_ or day, to or day, session.driver.id, None, page, page_size,
                                newest_first=order == "desc", sort=sort)
    result["items"] = [{**_booking_view(item), **{k: item[k] for k in _ROW_FIELDS}} for item in result["items"]]
    return result


@driver_router.get("/bookings/{booking_id}")
def get_booking(booking_id: int, conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_driver_ready)):
    booking = bookings.get(conn, now, booking_id)
    if booking["driver"]["id"] != session.driver.id:
        raise AppError(404, "not_found", "Pesanan tidak ditemukan.")
    return _booking_view(booking)
