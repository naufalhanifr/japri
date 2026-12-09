import logging

import httpx2

# URL Bot API memuat token bot. Logger HTTP mencetak URL di level INFO, jadi dibungkam di sini.
for _name in ("httpx", "httpx2", "httpcore", "httpcore2"):
    logging.getLogger(_name).setLevel(logging.WARNING)

_CODE_BY_STATUS = {400: "bad_request", 403: "forbidden", 429: "rate_limited"}
ALLOWED_UPDATES = ["message", "callback_query"]
COMMANDS = [
    {"command": "pesan", "description": "Admin: tautan masuk form pesanan"},
    {"command": "jadwal", "description": "Lihat jadwal Anda"},
    {"command": "oke", "description": "Terima pesanan baru"},
    {"command": "tolak", "description": "Tolak pesanan baru (wajib menulis alasan)"},
    {"command": "selesai", "description": "Tandai pesanan selesai"},
    {"command": "cancel", "description": "Batalkan pesanan (driver wajib menulis alasan)"},
]
_ADMIN_ONLY = {"pesan"}
_DRIVER_ONLY = {"jadwal", "tolak"}


def chat_commands(conn, chat_id):
    """Menu satu chat pribadi (ARD 32 M7): /oke /selesai /cancel untuk driver dan admin tertaut,
    /pesan hanya admin (PRD 16 R1), /jadwal dan /tolak hanya driver (PRD 19)."""
    driver = conn.execute("SELECT 1 FROM driver_telegram_link l JOIN driver d ON d.id = l.driver_id "
                          "WHERE l.telegram_chat_id = ? AND d.is_active = 1", (chat_id,)).fetchone()
    admin = conn.execute("SELECT 1 FROM admin WHERE telegram_chat_id = ? AND role = 'admin' AND is_active = 1",
                         (chat_id,)).fetchone()
    return [c for c in COMMANDS
            if (admin and c["command"] not in _DRIVER_ONLY) or (driver and c["command"] not in _ADMIN_ONLY)]


def apply_menus(conn, client):
    """Chat pribadi lain kosong, menu grup tetap lengkap, tiap chat driver/admin tertaut sesuai perannya.
    Hanya memanggil setMyCommands; webhook tidak disentuh. Mengembalikan jumlah chat yang diatur."""
    client.set_commands([], {"type": "default"})
    client.set_commands([c for c in COMMANDS if c["command"] not in _DRIVER_ONLY], {"type": "all_group_chats"})
    chats = {r[0] for r in conn.execute(
        "SELECT l.telegram_chat_id FROM driver_telegram_link l JOIN driver d ON d.id = l.driver_id WHERE d.is_active = 1 "
        "UNION SELECT telegram_chat_id FROM admin WHERE role = 'admin' AND is_active = 1 AND telegram_chat_id IS NOT NULL")}
    for chat_id in sorted(chats):
        client.set_commands(chat_commands(conn, chat_id), {"type": "chat", "chat_id": chat_id})
    return len(chats)


class TelegramError(Exception):
    """`code` singkat (SA 2.8); `detail` hanya dari `description` Telegram, tanpa URL dan token."""

    def __init__(self, code, detail=None, retry_after=None):
        super().__init__(code)
        self.code = code
        self.detail = detail
        self.retry_after = retry_after


class TelegramClient:
    def __init__(self, token, api_base="https://api.telegram.org", transport=None, timeout=10.0):
        self._token = token
        self._http = httpx2.Client(base_url=f"{api_base}/bot{token}/", timeout=timeout, transport=transport)

    def close(self):
        self._http.close()

    def _scrub(self, text):
        return text.replace(self._token, "***")[:300]

    def call(self, method, **params):
        try:
            resp = self._http.post(method, json=params)
        except httpx2.HTTPError as exc:
            raise TelegramError("network", type(exc).__name__) from None
        try:
            body = resp.json()
        except ValueError:
            body = {}
        if resp.status_code == 200 and body.get("ok"):
            return body.get("result")
        description = body.get("description") if isinstance(body, dict) else None
        detail = self._scrub(description) if isinstance(description, str) else None
        if resp.status_code >= 500:
            raise TelegramError("server_error", detail)
        extra = body.get("parameters") if isinstance(body, dict) else None
        retry_after = extra.get("retry_after") if isinstance(extra, dict) else None
        raise TelegramError(_CODE_BY_STATUS.get(resp.status_code, "bad_request"), detail,
                            retry_after if isinstance(retry_after, int) else None)

    def send_message(self, chat_id, text, reply_markup=None):
        params = {"chat_id": chat_id, "text": text, "parse_mode": "HTML", "link_preview_options": {"is_disabled": True}}
        if reply_markup:
            params["reply_markup"] = reply_markup
        return self.call("sendMessage", **params)["message_id"]

    def answer_callback(self, callback_query_id):
        self.call("answerCallbackQuery", callback_query_id=callback_query_id)

    def set_webhook(self, url, secret):
        self.call("setWebhook", url=url, secret_token=secret, allowed_updates=ALLOWED_UPDATES)

    def set_commands(self, commands, scope):
        self.call("setMyCommands", commands=commands, scope=scope)
