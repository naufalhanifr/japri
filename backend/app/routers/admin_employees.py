from fastapi import APIRouter, Depends, Request, Response
from fastapi.concurrency import run_in_threadpool
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .. import auth, employee_import
from ..audit import Actor
from ..deps import get_conn, get_now, require_admin
from ..errors import AppError

admin_router = APIRouter()


class EmployeeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    npp: str = Field(min_length=3, max_length=20)
    display_name: str = Field(min_length=1, max_length=100)
    division_id: int
    temporary_password: str = Field(min_length=12, max_length=1024)


class EmployeePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    npp: str = Field(default=None, min_length=3, max_length=20)
    display_name: str = Field(default=None, min_length=1, max_length=100)
    division_id: int = None
    is_active: bool = None

    @model_validator(mode="before")
    @classmethod
    def reject_null(cls, value):
        if isinstance(value, dict) and any(item is None for item in value.values()):
            raise ValueError("Field tidak boleh null.")
        return value


class EmployeeResetPassword(BaseModel):
    model_config = ConfigDict(extra="forbid")
    temporary_password: str = Field(min_length=12, max_length=1024)


@admin_router.post("/employees", status_code=201)
def create_employee(body: EmployeeIn, conn=Depends(get_conn), now=Depends(get_now),
                    session=Depends(require_admin)):
    return auth.create_employee(conn, body.npp, body.display_name, body.temporary_password, body.division_id, now,
                                Actor.admin(session.admin.id, session.admin.email))


@admin_router.get("/employees")
def list_employees(conn=Depends(get_conn), session=Depends(require_admin)):
    rows = conn.execute(
        "SELECT id, npp, display_name, division_id, is_active, must_change_password "
        "FROM admin WHERE role = 'employee' AND deleted_at IS NULL ORDER BY display_name, id"
    ).fetchall()
    return {"items": [{**dict(row), "is_active": bool(row["is_active"]),
                        "must_change_password": bool(row["must_change_password"])} for row in rows]}


@admin_router.patch("/employees/{employee_id}")
def update_employee(employee_id: int, body: EmployeePatch, conn=Depends(get_conn), now=Depends(get_now),
                    session=Depends(require_admin)):
    return auth.update_employee(conn, employee_id, body.model_dump(exclude_unset=True),
                                Actor.admin(session.admin.id, session.admin.email), now)


@admin_router.post("/employees/{employee_id}/reset-password", status_code=204)
def reset_employee_password(employee_id: int, body: EmployeeResetPassword, conn=Depends(get_conn), now=Depends(get_now),
                            session=Depends(require_admin)):
    auth.reset_employee_password(conn, employee_id, body.temporary_password,
                                 Actor.admin(session.admin.id, session.admin.email), now)


@admin_router.delete("/employees/{employee_id}", status_code=204)
def delete_employee(employee_id: int, conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_admin)):
    auth.delete_employee(conn, employee_id, now, Actor.admin(session.admin.id, session.admin.email))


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
    result = await run_in_threadpool(employee_import.import_file, conn, bytes(data), now,
                                     Actor.admin(session.admin.id, session.admin.email))
    return result
