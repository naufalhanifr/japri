import hmac
import ipaddress

from fastapi import Depends, Request

from . import auth
from .db import connect
from .errors import AppError

_SAFE_METHODS = ("GET", "HEAD", "OPTIONS")


def get_settings(request: Request):
    return request.app.state.settings


def get_now(request: Request):
    return request.app.state.clock()


def get_notifier(request: Request):
    return request.app.state.notifier


def get_conn(request: Request):
    conn = connect(request.app.state.settings.db_path)
    try:
        yield conn
    finally:
        conn.close()


def client_ip(request: Request, settings):
    """Alamat klien. X-Real-IP hanya dipercaya bila request datang dari proxy tepercaya (nginx)."""
    peer = request.client.host if request.client else "unknown"
    if peer in settings.trusted_proxies:
        forwarded = request.headers.get("x-real-ip", "").strip()
        try:
            return str(ipaddress.ip_address(forwarded))
        except ValueError:
            pass
    return peer


def get_public_conn(request: Request):
    """Koneksi khusus endpoint publik: menolak semua tulis di tingkat database (FR-6)."""
    conn = connect(request.app.state.settings.db_path)
    conn.execute("PRAGMA query_only=ON")
    try:
        yield conn
    finally:
        conn.close()


def _require_session(
    request: Request,
    conn=Depends(get_conn),
    settings=Depends(get_settings),
    now=Depends(get_now),
):
    token = request.cookies.get(auth.COOKIE_NAME)
    if not token:
        raise AppError(401, "unauthenticated", "Silakan login terlebih dahulu.")
    session = auth.load_session(conn, token, now, settings)
    if request.method not in _SAFE_METHODS:
        sent = request.headers.get("x-csrf-token", "")
        if not hmac.compare_digest(sent.encode(), session.csrf_token.encode()):
            raise AppError(403, "csrf_invalid", "Permintaan ditolak karena token keamanan tidak valid.")
    return session


def require_admin_session(
    request: Request,
    conn=Depends(get_conn),
    settings=Depends(get_settings),
    now=Depends(get_now),
):
    """Admin yang sudah login, termasuk yang masih wajib ganti sandi. Hanya untuk me, ganti sandi, dan logout."""
    session = _require_session(request, conn, settings, now)
    if session.admin.role != "admin":
        raise AppError(403, "forbidden", "Hanya admin yang dapat mengakses halaman ini.")
    auth.touch_session(conn, session.token_hash, now)
    return session


def require_admin(session=Depends(require_admin_session)):
    """Admin yang sudah ganti sandi sementara. Sandi sementara (must_change_password) menolak semua aksi lain (PO 2026-12-07)."""
    if session.admin.must_change_password:
        raise AppError(403, "password_change_required", "Ganti kata sandi sementara sebelum melanjutkan.")
    return session


def require_superadmin(session=Depends(require_admin)):
    if not session.admin.is_superadmin:
        raise AppError(403, "forbidden", "Hanya superadmin yang dapat mengakses halaman ini.")
    return session


def require_employee(
    request: Request,
    conn=Depends(get_conn),
    settings=Depends(get_settings),
    now=Depends(get_now),
):
    session = _require_session(request, conn, settings, now)
    if session.admin.role != "employee":
        raise AppError(403, "forbidden", "Hanya pegawai yang dapat mengakses halaman ini.")
    auth.touch_session(conn, session.token_hash, now)
    return session


def require_driver(request: Request, conn=Depends(get_conn), settings=Depends(get_settings), now=Depends(get_now)):
    token = request.cookies.get(auth.COOKIE_NAME)
    if not token:
        raise AppError(401, "unauthenticated", "Silakan login terlebih dahulu.")
    session = auth.load_driver_session(conn, token, now, settings)
    if request.method not in _SAFE_METHODS and not hmac.compare_digest(
            request.headers.get("x-csrf-token", "").encode(), session.csrf_token.encode()):
        raise AppError(403, "csrf_invalid", "Permintaan ditolak karena token keamanan tidak valid.")
    auth.touch_driver_session(conn, session.token_hash, now)
    return session


def require_driver_ready(session=Depends(require_driver)):
    if session.driver.must_change_password:
        raise AppError(403, "password_change_required", "Ganti kata sandi sementara sebelum melanjutkan.")
    return session


def require_employee_ready(session=Depends(require_employee)):
    if session.admin.must_change_password:
        raise AppError(403, "password_change_required", "Ganti kata sandi sementara sebelum melanjutkan.")
    return session
