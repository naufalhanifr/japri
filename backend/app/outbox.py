import asyncio
import logging
from datetime import timedelta

from . import bookings, messages
from .db import connect, transaction
from .telegram import TelegramError
from .timeutil import to_db

log = logging.getLogger("japri.outbox")
POLL_SECONDS = 2
REMIND_MINUTES = 5
CLAIM_SECONDS = 60  # jauh di atas timeout kirim (10 detik); juga jeda sebelum mencoba ulang
MAX_ATTEMPTS = 3
_TRANSIENT = ('network', 'server_error')
RETRY_SECONDS = 5  # bila 429 tidak menyebut retry_after
UPDATE_KEEP_DAYS = 7
_STALE_KINDS = ("booking_created", "booking_updated", "booking_confirm_request")


def queue_reminders(conn, now):
    """PRD 20 V1: maksimal satu pengingat per driver per 5 menit, untuk pesanan menunggu yang jadwalnya terdekat.

    Pesan apa pun tentang pesanan itu (mis. diubah) memulai ulang hitungan, restart tidak menebus yang terlewat, dan
    gagal kirim tidak menumpuk. BEGIN IMMEDIATE mencegah dua proses menulis ganda.
    """
    stamp, cutoff = to_db(now), to_db(now - timedelta(minutes=REMIND_MINUTES))
    with transaction(conn):
        waiting = {}
        for row in conn.execute(
                bookings._SELECT + " JOIN driver_telegram_link l ON l.driver_id = b.driver_id "
                "WHERE b.status = 'pending' AND b.deleted_at IS NULL ORDER BY b.start_at, b.id"):
            if bookings.last_end(row) > stamp:
                waiting.setdefault(row["driver_id"], []).append(row)
        for driver_id, rows in waiting.items():
            first = rows[0]
            recent = conn.execute(
                "SELECT 1 FROM telegram_message WHERE driver_id = ? AND to_group = 0 AND admin_id IS NULL "
                "AND (booking_id = ? OR text LIKE ?) AND (status = 'pending' OR COALESCE(sent_at, created_at) > ?)",
                (driver_id, first["id"], f"<b>{messages.REMINDER_TITLE}%", cutoff)).fetchone()
            if recent:
                continue
            conn.execute(
                "INSERT INTO telegram_message (driver_id, booking_id, kind, to_group, chat_id, text, status, created_at) "
                "SELECT ?, ?, 'booking_confirm_request', 0, telegram_chat_id, ?, 'pending', ? "
                "FROM driver_telegram_link WHERE driver_id = ?",
                (driver_id, first["id"], messages.reminder_text(first, len(rows) - 1), stamp, driver_id))


def send_pending(conn, client, now):
    """Kirim semua pesan `pending` berurutan menurut id (menjaga urutan per driver). Galat `network` dan `server_error`
    dicoba lagi hingga MAX_ATTEMPTS kali dengan jeda CLAIM_SECONDS, lalu `failed`; yang lain langsung `failed`. 429 membiarkan
    pesan `pending` dan meneruskan TelegramError supaya pemanggil menunggu."""
    sent = 0
    # Pesan `pending` ber-sent_at sedang dikirim atau menunggu coba ulang. Yang sudah melewati CLAIM_SECONDS dilepas:
    # prosesnya mati saat kirim, atau jeda coba ulang habis.
    conn.execute("UPDATE telegram_message SET sent_at = NULL WHERE status = 'pending' AND sent_at < ?",
                 (to_db(now() - timedelta(seconds=CLAIM_SECONDS)),))
    rows = conn.execute("SELECT id FROM telegram_message WHERE status = 'pending' ORDER BY id").fetchall()
    for (message_id,) in rows:
        msg = conn.execute(
            "SELECT m.*, b.status AS booking_status FROM telegram_message m JOIN booking b ON b.id = m.booking_id "
            "WHERE m.id = ? AND m.status = 'pending'",
            (message_id,),
        ).fetchone()
        if msg is None:
            continue
        # Permintaan konfirmasi yang booking-nya sudah bukan pending tidak perlu dikirim (dibatalkan atau sudah /oke).
        stale = msg["booking_status"] == "cancelled" or (
            msg["kind"] == "booking_confirm_request" and msg["booking_status"] != "pending"
        )
        if msg["kind"] in _STALE_KINDS and stale:
            conn.execute("UPDATE telegram_message SET status = 'skipped' WHERE id = ?", (message_id,))
            continue
        # Klaim sebelum kirim: proses lain yang membaca baris sama tidak mengirim ulang.
        stamp = to_db(now())  # selama `pending`, sent_at adalah waktu klaim
        claim = conn.execute(
            "UPDATE telegram_message SET sent_at = ? WHERE id = ? AND status = 'pending' AND sent_at IS NULL",
            (stamp, message_id))
        if claim.rowcount == 0:
            continue
        try:
            telegram_message_id = client.send_message(msg["chat_id"], msg["text"])
        except TelegramError as exc:
            if exc.code == "rate_limited":
                conn.execute("UPDATE telegram_message SET sent_at = NULL WHERE id = ?", (message_id,))
                raise
            tries = msg["attempts"] + 1
            if exc.code in _TRANSIENT and tries < MAX_ATTEMPTS:  # sent_at tetap terisi: jeda sebelum coba ulang
                conn.execute("UPDATE telegram_message SET attempts = ? WHERE id = ?", (tries, message_id))
                continue
            conn.execute(
                "UPDATE telegram_message SET status = 'failed', attempts = ?, sent_at = NULL, error_code = ?, error_detail = ? "
                "WHERE id = ?",
                (tries, exc.code, exc.detail, message_id),
            )
            continue
        conn.execute(
            "UPDATE telegram_message SET status = 'sent', attempts = ?, telegram_message_id = ?, sent_at = ? WHERE id = ?",
            (msg["attempts"] + 1, telegram_message_id, stamp, message_id),
        )
        sent += 1
    return sent


def run_once(db_path, client, now):
    conn = connect(db_path)
    try:
        queue_reminders(conn, now())
        sent = send_pending(conn, client, now)
        conn.execute("DELETE FROM telegram_update WHERE received_at < ?", (to_db(now() - timedelta(days=UPDATE_KEEP_DAYS)),))
        return sent
    finally:
        conn.close()


async def run_forever(db_path, client, now):
    while True:
        wait = POLL_SECONDS
        try:
            await asyncio.to_thread(run_once, db_path, client, now)
        except TelegramError as exc:  # hanya 429 yang sampai ke sini
            wait = max(POLL_SECONDS, exc.retry_after or RETRY_SECONDS)
            log.warning("Telegram membatasi kiriman, menunggu %s detik", wait)
        except Exception as exc:
            log.error("worker pesan Telegram gagal: %s", type(exc).__name__)
        await asyncio.sleep(wait)
