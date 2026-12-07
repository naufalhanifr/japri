"""Kelola Admin (PRD 17 S8). Hanya superadmin; semua route di sini ikut `require_superadmin`."""

from typing import Optional

from fastapi import APIRouter, Depends, Response
from pydantic import BaseModel, ConfigDict, Field

from .. import auth
from ..audit import Actor
from ..deps import get_conn, get_now, require_superadmin

router = APIRouter(dependencies=[Depends(require_superadmin)])


class AdminIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(min_length=3, max_length=254)
    display_name: str = Field(min_length=1, max_length=100)
    is_superadmin: bool = False


class AdminPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: Optional[str] = Field(default=None, min_length=3, max_length=254)
    display_name: Optional[str] = Field(default=None, min_length=1, max_length=100)
    is_superadmin: Optional[bool] = None
    is_active: Optional[bool] = None


class AdminPassword(BaseModel):
    model_config = ConfigDict(extra="forbid")
    temporary_password: str = Field(min_length=8, max_length=1024)


def _actor(session):
    return Actor.admin(session.admin.id, session.admin.email)


@router.get("/admins")
def list_admins(conn=Depends(get_conn), session=Depends(require_superadmin)):
    return auth.list_admins(conn, session.admin.id)


@router.post("/admins", status_code=201)
def create_admin(body: AdminIn, conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_superadmin)):
    item, temporary = auth.add_admin(conn, _actor(session), now, body.email, body.display_name, body.is_superadmin,
                                     session.admin.id)
    # Kata sandi sementara hanya ada di respons ini, tidak di log, audit, atau Jira.
    return {"admin": item, "temporary_password": temporary}


@router.patch("/admins/{admin_id}")
def update_admin(admin_id: int, body: AdminPatch, conn=Depends(get_conn), now=Depends(get_now),
                 session=Depends(require_superadmin)):
    return auth.update_admin(conn, _actor(session), now, admin_id, session.admin.id,
                             body.model_dump(exclude_unset=True))


@router.post("/admins/{admin_id}/reset-password", status_code=204, response_class=Response)
def reset_admin_password(admin_id: int, body: AdminPassword, conn=Depends(get_conn), now=Depends(get_now),
                         session=Depends(require_superadmin)):
    auth.reset_admin_password(conn, _actor(session), now, admin_id, body.temporary_password)
