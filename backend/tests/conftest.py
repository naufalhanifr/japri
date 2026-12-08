from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app import auth, migrate
from app.config import Settings
from app.db import connect
from app.main import create_app

PASSWORD = "kata-sandi-uji-1234"
EMAIL = "admin@example.test"


class FakeClock:
    def __init__(self):
        self.value = datetime(2026, 11, 23, 3, 0, 0, tzinfo=timezone.utc)

    def __call__(self):
        return self.value

    def advance(self, **kwargs):
        self.value += timedelta(**kwargs)


@pytest.fixture
def settings(tmp_path):
    return Settings(db_path=str(tmp_path / "japri.db"), trusted_proxies=("testclient",))


@pytest.fixture
def conn(settings):
    c = connect(settings.db_path)
    migrate.up(c)
    yield c
    c.close()


@pytest.fixture
def clock():
    return FakeClock()


@pytest.fixture
def admin_id(conn, clock):
    return auth.create_admin(conn, EMAIL, "Admin Uji", PASSWORD, clock())


class RecordingNotifier:
    """Mencatat titik panggil pesan dan memastikan dipanggil di dalam transaksi perubahan datanya."""

    def __init__(self):
        self.calls = []

    def enqueue(self, conn, *, kind, booking_id, driver_id, now, previous=None, before=None, to_group=None,
                copy_admins=False):
        assert conn.in_transaction
        self.calls.append((kind, booking_id, driver_id))

    @property
    def kinds(self):
        return [c[0] for c in self.calls]


@pytest.fixture
def notifier():
    return RecordingNotifier()


@pytest.fixture
def app(settings, conn, clock, notifier):
    return create_app(settings, clock, notifier)


class FakeTelegram:
    """Pengganti TelegramClient: mencatat pesan keluar, dan bisa dipaksa gagal per chat."""

    def __init__(self):
        self.sent = []
        self.answered = []
        self.commands = []
        self.fail = {}
        self._next_id = 1000

    def send_message(self, chat_id, text, reply_markup=None):
        if chat_id in self.fail:
            raise self.fail[chat_id]
        self._next_id += 1
        self.sent.append({"chat_id": chat_id, "text": text, "markup": reply_markup, "message_id": self._next_id})
        return self._next_id

    def answer_callback(self, callback_query_id):
        self.answered.append(callback_query_id)

    def set_commands(self, commands, scope):
        self.commands.append(([c["command"] for c in commands], scope))

    def to(self, chat_id):
        return [m for m in self.sent if m["chat_id"] == chat_id]


@pytest.fixture
def tg():
    return FakeTelegram()


@pytest.fixture
def client(app):
    return TestClient(app, base_url="https://testserver")


def login(client, email=EMAIL, password=PASSWORD, ip=None):
    headers = {"X-Real-IP": ip} if ip else {}
    return client.post("/api/admin/login", json={"email": email, "password": password}, headers=headers)


@pytest.fixture
def session(client, admin_id):
    """Klien yang sudah login; mengembalikan (client, csrf_token)."""
    r = login(client)
    assert r.status_code == 200
    return client, r.json()["csrf_token"]


def hdr(csrf):
    return {"X-CSRF-Token": csrf}


@pytest.fixture
def division_id(conn):
    division = conn.execute("INSERT INTO division (name, sort_order) VALUES ('Operasional', 1)").lastrowid
    category = conn.execute(
        "INSERT INTO destination_category (division_id, name) VALUES (?, 'Umum')", (division,)
    ).lastrowid
    employee = conn.execute(
        "INSERT INTO admin (email, npp, password_hash, display_name, role, division_id, created_at) "
        "VALUES ('fixture@example.test', 'LEGACY-' || (SELECT coalesce(max(id),0)+1 FROM admin), 'h', 'Maya', 'employee', ?, 'x')", (division,)
    ).lastrowid
    return DivisionWithCategory(division, category, employee)


class DivisionWithCategory(int):
    def __new__(cls, value, category_id, employee_id):
        result = int.__new__(cls, value)
        result.category_id = category_id
        result.employee_id = employee_id
        return result


def driver_body(**kw):
    body = {"name": "Budi Santoso", "phone": "0812-3456-7890", "vehicle_type": "Innova", "vehicle_plate": "b 1234 xx"}
    body.update(kw)
    return body


def make_driver(session, **kw):
    client, csrf = session
    r = client.post("/api/admin/drivers", json=driver_body(**kw), headers=hdr(csrf))
    assert r.status_code == 201, r.text
    return r.json()


def booking_body(driver_id, division_id, **kw):
    body = {
        "driver_id": driver_id, "requester_name": "Maya", "division_id": division_id, "destination": "Bandara Halim",
        "schedule_type": "per_jam", "start_date": "2026-11-23", "end_date": "2026-11-23",
        "start_time": "14:00", "end_time": "16:00",
    }
    body.update(kw)
    if "category_id" not in kw and isinstance(division_id, DivisionWithCategory):
        body["category_id"] = division_id.category_id
    if isinstance(division_id, DivisionWithCategory):
        body["requester_employee_id"] = division_id.employee_id
    return body


def _ensure_linked(client, driver_id):
    conn = connect(client.app.state.settings.db_path)
    try:
        if conn.execute("SELECT 1 FROM driver_telegram_link WHERE driver_id = ?", (driver_id,)).fetchone() is None:
            link_driver(conn, driver_id, chat_id=800000 + driver_id)
    finally:
        conn.close()


def make_booking(session, driver_id, division_id, *, link=True, confirm=True, **kw):
    """Booking baru selalu pending (ADR-010) dan butuh driver tertaut. Secara bawaan driver ditautkan dan booking
    langsung dikonfirmasi lewat DB, supaya tes yang bukan tentang alur konfirmasi tetap memakai booking `active`."""
    client, csrf = session
    if link:
        _ensure_linked(client, driver_id)
    if "category_id" not in kw and isinstance(division_id, DivisionWithCategory):
        options = client.get("/api/admin/destination-options/category", params={"division_id": division_id}).json()["items"]
        name = f"Uji {max(item['id'] for item in options) + 1}"
        created = client.post("/api/admin/destination-options/category", headers=hdr(csrf),
                              json={"division_id": division_id, "name": name})
        assert created.status_code == 201, created.text
        kw["category_id"] = created.json()["id"]
    body = booking_body(driver_id, division_id, **kw)
    now = client.app.state.clock()
    wib = timezone(timedelta(hours=7))
    start = datetime.fromisoformat(f"{body['start_date']}T{body.get('start_time') or '00:00'}").replace(tzinfo=wib)
    if start < now:
        # Booking baru tidak boleh di masa lalu (ARD 32 M6). Tes yang butuh booking yang sudah jalan membuatnya lewat
        # layanan dengan jam sebelum mulai, seperti saat booking itu dulu dibuat.
        from datetime import date, time

        from app import bookings
        from app.audit import Actor

        data = {**body, "start_date": date.fromisoformat(body["start_date"]),
                "end_date": date.fromisoformat(body["end_date"]) if body.get("end_date") else None}
        for key in ("start_time", "end_time"):
            data[key] = time.fromisoformat(body[key]) if body.get(key) else None
        db = connect(client.app.state.settings.db_path)
        try:
            created = bookings.create(db, Actor.admin(1, EMAIL), start.astimezone(timezone.utc) - timedelta(hours=1),
                                      client.app.state.notifier, data)
        finally:
            db.close()
        r = type("R", (), {"status_code": 201, "text": "", "json": lambda self: created})()
    else:
        r = client.post("/api/admin/bookings", json=body, headers=hdr(csrf))
    assert r.status_code == 201, r.text
    out = r.json()
    if confirm:
        conn = connect(client.app.state.settings.db_path)
        try:
            conn.execute(
                "UPDATE booking SET status = 'active', ack_at = created_at WHERE id = ?", (out["booking"]["id"],)
            )
        finally:
            conn.close()
        out["booking"] = client.get(f"/api/admin/bookings/{out['booking']['id']}").json()
    return out


BOT_TOKEN = "123456:TEST-bot-token-value"
WEBHOOK_SECRET = "webhook-secret-uji"
GROUP_ID = -1001234567890
BOT_USERNAME = "japri_test_bot"
ADMIN_TG = 9001
DRIVER_CHAT = 5001


@pytest.fixture
def tsettings(settings):
    return replace(
        settings, telegram_bot_token=BOT_TOKEN, telegram_webhook_secret=WEBHOOK_SECRET,
        telegram_bot_username=BOT_USERNAME, telegram_group_chat_id=GROUP_ID,
    )


@pytest.fixture
def tapp(tsettings, conn, clock, tg):
    """Aplikasi dengan OutboxNotifier asli dan Telegram palsu."""
    return create_app(tsettings, clock, None, tg)


@pytest.fixture
def tclient(tapp):
    return TestClient(tapp, base_url="https://testserver")


@pytest.fixture
def tsession(tclient, admin_id):
    r = login(tclient)
    assert r.status_code == 200
    return tclient, r.json()["csrf_token"]


def link_driver(conn, driver_id, chat_id=DRIVER_CHAT, user_id=None):
    user_id = user_id or chat_id
    conn.execute(
        "INSERT INTO driver_telegram_link (driver_id, telegram_chat_id, telegram_user_id, telegram_name, linked_at) "
        "VALUES (?, ?, ?, 'Budi', '2026-11-22T00:00:00Z')",
        (driver_id, chat_id, user_id),
    )


def flush(app, conn=None):
    """Jalankan satu putaran worker secara sinkron, seperti yang dilakukan tugas latar."""
    from app import outbox

    return outbox.run_once(app.state.settings.db_path, app.state.telegram, app.state.clock)


_update_ids = iter(range(1, 10**9))


def message_update(text, user=DRIVER_CHAT, chat=None, chat_type="private", reply_to=None, update_id=None):
    msg = {"message_id": 1, "from": {"id": user, "first_name": "Budi"}, "chat": {"id": chat or user, "type": chat_type}, "text": text}
    if reply_to is not None:
        msg["reply_to_message"] = {"message_id": reply_to}
    return {"update_id": update_id or next(_update_ids), "message": msg}


def callback_update(data, user=DRIVER_CHAT, chat=None):
    return {
        "update_id": next(_update_ids),
        "callback_query": {"id": f"cb{next(_update_ids)}", "from": {"id": user}, "data": data,
                           "message": {"message_id": 7, "chat": {"id": chat or user, "type": "private"}}},
    }


def group_update(text, user=ADMIN_TG, reply_to=None):
    return message_update(text, user=user, chat=GROUP_ID, chat_type="supergroup", reply_to=reply_to)


def post_update(client, update, secret=WEBHOOK_SECRET):
    headers = {"X-Telegram-Bot-Api-Secret-Token": secret} if secret is not None else {}
    return client.post("/api/telegram/webhook", json=update, headers=headers)


@pytest.fixture
def legacy_multi_day(monkeypatch):
    """Pesanan lintas hari lama masih ada di data; API baru menolak membuatnya (PRD 19 U6)."""
    from app import bookings
    monkeypatch.setattr(bookings, "reject_multi_day", lambda segments: None)


@pytest.fixture
def no_weekly_limit(monkeypatch):
    """Untuk tes bentrok jam: batas kategori mingguan (PRD 19 U7) dimatikan agar tidak mendahului."""
    from app import bookings
    monkeypatch.setattr(bookings, "_reject_weekly_duplicate", lambda *args, **kwargs: None)
