from fastapi import APIRouter, Depends, Request, Response
from pydantic import BaseModel, ConfigDict, Field, model_validator

from .. import auth
from ..audit import Actor
from ..deps import client_ip, get_conn, get_now, get_settings, require_admin, require_admin_session
from .admin_employees import admin_router as employees_admin_router
from .bookings import router as bookings_router
from .drivers import router as drivers_router
from .destination_catalog import router as destination_catalog_router
from .admins import router as admins_router
from .telegram import admin_router as telegram_admin_router

# Satu-satunya endpoint admin tanpa sesi. Jangan menaruh route lain di router ini.
login_router = APIRouter(prefix="/api/admin")
unified_login_router = APIRouter(prefix="/api")

# Default tolak: semua route di router ini wajib sesi admin, dan request ubah data wajib CSRF.
admin_router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin)])
# Tanpa gerbang ganti sandi: hanya agar admin dengan sandi sementara bisa melihat diri sendiri, ganti sandi, dan keluar.
admin_session_router = APIRouter(prefix="/api/admin", dependencies=[Depends(require_admin_session)])
admin_router.include_router(drivers_router)
admin_router.include_router(destination_catalog_router)
admin_router.include_router(employees_admin_router)
admin_router.include_router(bookings_router)
admin_router.include_router(telegram_admin_router)
admin_router.include_router(admins_router)


class LoginIn(BaseModel):
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=1024)


class UnifiedLoginIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    identifier: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=1024)


class ProfilePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    display_name: str = Field(default=None, min_length=1, max_length=100)
    email: str = Field(default=None, min_length=3, max_length=254)
    telegram_link: str = Field(default=None, max_length=100)  # "" menghapus
    is_grab_contact: bool = None

    @model_validator(mode="before")
    @classmethod
    def reject_null(cls, value):
        if isinstance(value, dict) and any(item is None for item in value.values()):
            raise ValueError("Field tidak boleh null.")
        return value


class PasswordIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    current_password: str = Field(min_length=1, max_length=1024)
    new_password: str = Field(min_length=8, max_length=1024)


def _admin_body(identity):
    return {"id": identity.id, "email": identity.email, "display_name": identity.display_name,
            "is_superadmin": identity.is_superadmin, "must_change_password": identity.must_change_password}


def _driver_body(identity):
    return {"id": identity.id, "display_name": identity.display_name,
            "must_change_password": identity.must_change_password}


@unified_login_router.post("/login")
def unified_login(body: UnifiedLoginIn, request: Request, response: Response, conn=Depends(get_conn),
                  settings=Depends(get_settings), now=Depends(get_now)):
    identity, token, csrf = auth.login(conn, settings, body.identifier, body.password,
                                       client_ip(request, settings), request.headers.get("user-agent"), now)
    response.set_cookie(auth.COOKIE_NAME, token, max_age=settings.session_ttl_minutes * 60, path="/",
                        httponly=True, secure=settings.cookie_secure, samesite="lax")
    response.headers["Cache-Control"] = "no-store"
    account = (_driver_body(identity) if identity.role == "driver" else
               _admin_body(identity) if identity.role == "admin" else
               {"id": identity.id, "npp": identity.npp, "display_name": identity.display_name,
                "division_id": identity.division_id, "must_change_password": identity.must_change_password})
    return {"role": identity.role, "account": account, "csrf_token": csrf}


@login_router.post("/login")
def login(
    body: LoginIn,
    request: Request,
    response: Response,
    conn=Depends(get_conn),
    settings=Depends(get_settings),
    now=Depends(get_now),
):
    identity, token, csrf = auth.login(
        conn, settings, body.email, body.password, client_ip(request, settings), request.headers.get("user-agent"), now,
        role="admin",
    )
    response.set_cookie(
        auth.COOKIE_NAME,
        token,
        max_age=settings.session_ttl_minutes * 60,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
    )
    response.headers["Cache-Control"] = "no-store"
    return {"admin": _admin_body(identity), "csrf_token": csrf}


@admin_session_router.get("/me")
def me(response: Response, session=Depends(require_admin_session)):
    response.headers["Cache-Control"] = "no-store"
    return {"admin": _admin_body(session.admin), "csrf_token": session.csrf_token}


@admin_router.get("/profile")
def get_profile(conn=Depends(get_conn), session=Depends(require_admin)):
    return {"admin": auth.admin_profile(conn, session.admin.id)}


@admin_router.patch("/profile")
def update_profile(body: ProfilePatch, conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_admin)):
    return {"admin": auth.update_admin_profile(conn, session.admin.id, body.model_dump(exclude_unset=True),
                                                Actor.admin(session.admin.id, session.admin.email), now)}


@admin_session_router.post("/change-password", status_code=204)
def change_password(body: PasswordIn, response: Response, conn=Depends(get_conn), settings=Depends(get_settings),
                    now=Depends(get_now), session=Depends(require_admin_session)):
    auth.change_admin_password(conn, session.admin.id, body.current_password, body.new_password,
                               Actor.admin(session.admin.id, session.admin.email), now)
    response.delete_cookie(auth.COOKIE_NAME, path="/", httponly=True, secure=settings.cookie_secure, samesite="lax")


@admin_session_router.post("/logout", status_code=204, response_class=Response)
def logout(conn=Depends(get_conn), settings=Depends(get_settings), session=Depends(require_admin_session)):
    auth.end_session(conn, session.token_hash)
    response = Response(status_code=204)
    response.delete_cookie(
        auth.COOKIE_NAME, path="/", httponly=True, secure=settings.cookie_secure, samesite="lax"
    )
    return response
