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
UPDATE_KEEP_DAYS = 7
_STALE_KINDS = ("booking_created", "booking_updated", "booking_confirm_request")


def queue_reminders(conn, now):
    """PRD 20 V1: pesanan yang belum dijawab driver diingatkan tiap 5 menit sampai jadwalnya lewat.

    Jarak dihitung dari pesan privat terakhir ke driver, jadi ubah pesanan memulai ulang hitungan, restart tidak
    menebus yang terlewat, dan gagal kirim tidak menumpuk. BEGIN IMMEDIATE mencegah dua proses menulis ganda.
    """
    cutoff = to_db(now - timedelta(minutes=REMIND_MINUTES))
    with transaction(conn):
        rows = conn.execute(
            bookings._SELECT + " JOIN driver_telegram_link l ON l.driver_id = b.driver_id "
            "WHERE b.status = 'pending' AND b.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM telegram_message m "
            "WHERE m.booking_id = b.id AND m.driver_id = b.driver_id AND m.to_group = 0 AND m.admin_id IS NULL "
            "AND (m.created_at > ? OR (m.status = 'pending' AND m.attempts = 0)))", (cutoff,)).fetchall()
        for row in rows:
            if bookings.last_end(row) <= to_db(now):
                continue
            conn.execute(
                "INSERT INTO telegram_message (driver_id, booking_id, kind, to_group, chat_id, text, status, created_at) "
                "SELECT ?, ?, 'booking_confirm_request', 0, telegram_chat_id, ?, 'pending', ? "
                "FROM driver_telegram_link WHERE driver_id = ?",
                (row["driver_id"], row["id"], messages.reminder_text(row), to_db(now), row["driver_id"]))


def send_pending(conn, client, now):
    """Kirim semua pesan `pending` berurutan menurut id (menjaga urutan per driver). Satu percobaan per pesan, tanpa coba ulang."""
    sent = 0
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
        claim = conn.execute(
            "UPDATE telegram_message SET attempts = 1 WHERE id = ? AND status = 'pending' AND attempts = 0", (message_id,))
        if claim.rowcount == 0:
            continue
        stamp = to_db(now())
        try:
            telegram_message_id = client.send_message(msg["chat_id"], msg["text"])
        except TelegramError as exc:
            conn.execute(
                "UPDATE telegram_message SET status = 'failed', attempts = 1, error_code = ?, error_detail = ? WHERE id = ?",
                (exc.code, exc.detail, message_id),
            )
            continue
        conn.execute(
            "UPDATE telegram_message SET status = 'sent', attempts = 1, telegram_message_id = ?, sent_at = ? WHERE id = ?",
            (telegram_message_id, stamp, message_id),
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
        try:
            await asyncio.to_thread(run_once, db_path, client, now)
        except Exception as exc:
            log.error("worker pesan Telegram gagal: %s", type(exc).__name__)
        await asyncio.sleep(POLL_SECONDS)
