import hmac
import logging
import re
from typing import Literal, Optional

from fastapi import APIRouter, Depends, Query, Request, Response
from fastapi.responses import HTMLResponse, RedirectResponse
from pydantic import BaseModel, ConfigDict
from fastapi.concurrency import run_in_threadpool

from .. import admin_telegram, auth, telegram_bot, telegram_link
from ..audit import Actor
from ..deps import client_ip, get_conn, get_notifier, get_now, get_settings, require_admin
from ..errors import AppError
from ..timeutil import to_db, to_wib_iso

log = logging.getLogger("japri.telegram")
SECRET_HEADER = "x-telegram-bot-api-secret-token"

webhook_router = APIRouter()
admin_router = APIRouter()
# Tanpa require_admin: tautan login dari bot dipakai sebelum ada sesi.
login_link_router = APIRouter(prefix="/api/admin")


def require_secret(request: Request, settings=Depends(get_settings)):
    sent = request.headers.get(SECRET_HEADER, "")
    expected = settings.telegram_webhook_secret
    if not expected or not hmac.compare_digest(sent.encode(), expected.encode()):
        raise AppError(403, "forbidden", "Permintaan ditolak.")


def _flush(client, actions):
    """Balasan dikirim setelah data tersimpan. Gagal kirim balasan tidak membatalkan apa pun."""
    if client is None:
        return
    for action in actions:
        try:
            if action[0] == "answer":
                client.answer_callback(action[1])
            elif action[0] == "commands":
                client.set_commands(action[2], {"type": "chat", "chat_id": action[1]})
            else:
                client.send_message(action[1], action[2], action[3])
        except Exception as exc:
            log.error("balasan Telegram gagal: %s", getattr(exc, "code", type(exc).__name__))


def _process(conn, settings, now, notifier, client, update):
    update_id = update.get("update_id") if isinstance(update, dict) else None
    if isinstance(update_id, bool) or not isinstance(update_id, int):
        return
    inserted = conn.execute(
        "INSERT OR IGNORE INTO telegram_update (update_id, received_at) VALUES (?, ?)", (update_id, to_db(now))
    )
    if inserted.rowcount == 0:
        return
    try:
        actions = telegram_bot.handle_update(conn, settings, now, notifier, update)
    except Exception:
        conn.execute("DELETE FROM telegram_update WHERE update_id = ?", (update_id,))
        raise
    _flush(client, actions)


@webhook_router.post("/api/telegram/webhook", dependencies=[Depends(require_secret)])
async def webhook(request: Request, conn=Depends(get_conn), settings=Depends(get_settings), now=Depends(get_now),
                  notifier=Depends(get_notifier)):
    try:
        update = await request.json()
    except ValueError:
        update = None
    await run_in_threadpool(_process, conn, settings, now, notifier, request.app.state.telegram, update)
    return Response(status_code=200)


@admin_router.post("/drivers/{driver_id}/telegram-link", status_code=201)
def create_link(driver_id: int, conn=Depends(get_conn), settings=Depends(get_settings), now=Depends(get_now),
                session=Depends(require_admin)):
    return telegram_link.create_code(conn, Actor.admin(session.admin.id, session.admin.email), now, settings, driver_id)


class NotifyIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    notify_employee_bookings: bool


def _me(session):
    return Actor.admin(session.admin.id, session.admin.email)


@admin_router.get("/telegram")
def telegram_status(response: Response, conn=Depends(get_conn), settings=Depends(get_settings),
                    session=Depends(require_admin)):
    response.headers["Cache-Control"] = "no-store"
    return admin_telegram.status(conn, settings, session.admin.id)


@admin_router.post("/telegram/link-code", status_code=201)
def telegram_link_code(response: Response, conn=Depends(get_conn), settings=Depends(get_settings),
                       now=Depends(get_now), session=Depends(require_admin)):
    response.headers["Cache-Control"] = "no-store"
    return admin_telegram.create_code(conn, _me(session), now, settings)


@admin_router.delete("/telegram/link", status_code=204)
def telegram_unlink(conn=Depends(get_conn), now=Depends(get_now), session=Depends(require_admin)):
    admin_telegram.unlink(conn, _me(session), now)


@admin_router.patch("/telegram/settings")
def telegram_settings(body: NotifyIn, conn=Depends(get_conn), settings=Depends(get_settings), now=Depends(get_now),
                      session=Depends(require_admin)):
    admin_telegram.set_notify(conn, _me(session), now, body.notify_employee_bookings)
    return admin_telegram.status(conn, settings, session.admin.id)


_TOKEN = re.compile(r"^[A-Za-z0-9_-]{20,100}$")
_NO_CACHE = {"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"}
_CONTINUE_PAGE = (
    "<!doctype html><html lang=\"id\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" "
    "content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\">"
    "<title>Lanjutkan masuk</title><style>body{font-family:system-ui,sans-serif;display:grid;place-items:center;"
    "min-height:100vh;margin:0}form{text-align:center;padding:16px}button{font:inherit;padding:12px 24px;"
    "min-height:44px;cursor:pointer}</style></head><body><form method=\"post\"><p>Lanjutkan masuk ke form booking.</p>"
    "<button type=\"submit\">Lanjutkan masuk</button></form></body></html>"
)


@login_link_router.get("/telegram-login/{token}", response_class=HTMLResponse)
def telegram_login_page(token: str):
    """Tautan tombol /booking. Hanya halaman 'Lanjutkan masuk': GET tidak menyentuh token, jadi pemindai tautan tidak
    menghabiskannya (ARD 29 L1). Halaman sama untuk token apa pun, supaya tidak membocorkan keabsahannya."""
    return HTMLResponse(_CONTINUE_PAGE, headers={**_NO_CACHE, "Content-Security-Policy": "default-src 'none'; "
                                                 "style-src 'unsafe-inline'; form-action 'self'"})


@login_link_router.post("/telegram-login/{token}", status_code=303)
def telegram_login(token: str, request: Request, conn=Depends(get_conn), settings=Depends(get_settings),
                   now=Depends(get_now)):
    """Penukaran token: membuat sesi admin biasa dan menandai token terpakai secara atomik. Gagal apa pun: ke /login."""
    try:
        if not _TOKEN.match(token):
            raise AppError(401, "invalid_token", "Tautan tidak berlaku.")
        cookie, _ = admin_telegram.redeem_login_token(conn, settings, now, token, client_ip(request, settings),
                                                      request.headers.get("user-agent"))
    except AppError:
        return RedirectResponse("/login", 303, headers=_NO_CACHE)
    response = RedirectResponse("/admin/booking", 303, headers=_NO_CACHE)
    response.set_cookie(auth.COOKIE_NAME, cookie, max_age=settings.session_ttl_minutes * 60, path="/", httponly=True,
                        secure=settings.cookie_secure, samesite="lax")
    return response


@admin_router.get("/telegram-messages")
def list_messages(
    status: Optional[Literal["pending", "sent", "failed", "skipped"]] = None,
    driver_id: Optional[int] = None,
    booking_id: Optional[int] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    conn=Depends(get_conn),
):
    where, params = ["1 = 1"], {}
    for column, value in (("m.status", status), ("m.driver_id", driver_id), ("m.booking_id", booking_id)):
        if value is not None:
            key = column.split(".")[1]
            where.append(f"{column} = :{key}")
            params[key] = value
    where_sql = " WHERE " + " AND ".join(where)
    join = (" FROM telegram_message m JOIN driver d ON d.id = m.driver_id JOIN booking b ON b.id = m.booking_id "
            "LEFT JOIN admin ad ON ad.id = m.admin_id")
    total = conn.execute("SELECT COUNT(*)" + join + where_sql, params).fetchone()[0]
    rows = conn.execute(
        "SELECT m.*, d.name AS driver_name, ad.display_name AS admin_name, b.destination, b.start_at" + join + where_sql
        + " ORDER BY m.id DESC LIMIT :limit OFFSET :offset",
        {**params, "limit": page_size, "offset": (page - 1) * page_size},
    ).fetchall()
    failed = conn.execute("SELECT COUNT(*) FROM telegram_message WHERE status = 'failed'").fetchone()[0]
    items = [
        {
            "id": r["id"], "kind": r["kind"], "status": r["status"], "error_code": r["error_code"],
            "error_detail": r["error_detail"], "attempts": r["attempts"], "to_group": bool(r["to_group"]),
            "recipient": "admin" if r["admin_id"] else "group" if r["to_group"] else "driver",
            "admin": {"id": r["admin_id"], "name": r["admin_name"]} if r["admin_id"] else None,
            "driver": {"id": r["driver_id"], "name": r["driver_name"]},
            "booking": {"id": r["booking_id"], "destination": r["destination"], "start_at": to_wib_iso(r["start_at"])},
            "created_at": to_wib_iso(r["created_at"]),
            "sent_at": to_wib_iso(r["sent_at"]) if r["sent_at"] else None,
        }
        for r in rows
    ]
    return {"items": items, "page": page, "page_size": page_size, "total": total, "failed_count": failed}
