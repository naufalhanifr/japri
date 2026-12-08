from typing import Annotated, Optional

from fastapi import APIRouter, Depends
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, StringConstraints

from .. import auth, drivers
from ..audit import Actor
from ..deps import get_conn, get_now, require_admin
from ..errors import AppError

router = APIRouter()

Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
VehicleType = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=50)]
Plate = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=15)]
Phone = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Npp = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=20)]
TemporaryPassword = Annotated[str, StringConstraints(min_length=1, max_length=1024)]
Alias = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=32)]
EarliestStart = Annotated[str, StringConstraints(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]


class DriverIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Name
    phone: Phone
    vehicle_type: VehicleType
    vehicle_plate: Plate
    command_alias: Optional[Alias] = None
    earliest_start_time: Optional[EarliestStart] = None
    # Hanya-tulis (PRD 19 U1): tidak pernah muncul di respons mana pun.
    npp: Optional[Npp] = None
    temporary_password: Optional[TemporaryPassword] = None


class DriverPatch(BaseModel):
    """Field parsial: yang tidak dikirim tidak berubah, dan nilai null ditolak."""

    model_config = ConfigDict(extra="forbid")
    name: Name = None
    phone: Phone = None
    vehicle_type: VehicleType = None
    vehicle_plate: Plate = None
    command_alias: Alias = None
    earliest_start_time: Optional[EarliestStart] = None
    is_active: bool = None
    is_on_leave: bool = None
    npp: Npp = None
    temporary_password: TemporaryPassword = None


@router.get("/drivers")
def list_drivers(
    is_active: Optional[bool] = None,
    telegram_linked: Optional[bool] = None,
    conn=Depends(get_conn),
    now=Depends(get_now),
):
    return drivers.list_all(conn, now, is_active, telegram_linked)


@router.get("/drivers/{driver_id}/chat", status_code=302)
def chat_driver(driver_id: int, conn=Depends(get_conn), session=Depends(require_admin)):
    return RedirectResponse(drivers.chat_url(conn, driver_id), 302, headers={"Cache-Control": "no-store"})


def grab_contact_body(conn):
    row = auth.grab_contact(conn)
    return {"configured": row is not None, "display_name": row["display_name"] if row else None}


def grab_contact_redirect(conn):
    row = auth.grab_contact(conn)
    if row is None:
        raise AppError(404, "grab_contact_missing", "Kontak Grab Bisnis belum diatur.")
    return RedirectResponse("https://t.me/" + row["contact_telegram"], 302, headers={"Cache-Control": "no-store"})


@router.get("/grab-contact")
def grab_contact(conn=Depends(get_conn)):
    return grab_contact_body(conn)


@router.get("/grab-contact/chat", status_code=302)
def chat_grab_contact(conn=Depends(get_conn)):
    return grab_contact_redirect(conn)


@router.post("/drivers", status_code=201)
def create_driver(body: DriverIn, conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_admin)):
    driver, warnings = drivers.create(conn, Actor.admin(session.admin.id, session.admin.email), now, body.model_dump())
    return {**driver, "warnings": warnings}


@router.patch("/drivers/{driver_id}")
def update_driver(
    driver_id: int, body: DriverPatch, conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_admin)
):
    driver, warnings = drivers.update(
        conn, Actor.admin(session.admin.id, session.admin.email), now, driver_id, body.model_dump(exclude_unset=True)
    )
    return {**driver, "warnings": warnings}
