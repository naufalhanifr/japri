CREATE TEMP TABLE migrasi_0015_guard (n INTEGER CONSTRAINT down_ditolak_tautan_atau_salinan_admin_tersimpan CHECK (n = 0));
INSERT INTO migrasi_0015_guard SELECT
    (SELECT COUNT(*) FROM admin WHERE telegram_chat_id IS NOT NULL OR notify_employee_bookings = 1)
    + (SELECT COUNT(*) FROM telegram_message WHERE admin_id IS NOT NULL);
DROP TABLE migrasi_0015_guard;
DROP TABLE admin_login_token;
DROP TABLE admin_telegram_code;
CREATE TABLE telegram_message_old (
    id INTEGER PRIMARY KEY,
    driver_id INTEGER NOT NULL REFERENCES driver (id),
    booking_id INTEGER NOT NULL REFERENCES booking (id),
    kind TEXT NOT NULL CHECK (kind IN (
        'booking_created', 'booking_updated', 'booking_cancelled', 'booking_completed_by_admin', 'booking_confirmed',
        'booking_confirm_request', 'booking_cancelled_by_driver', 'booking_completed_by_driver'
    )),
    to_group INTEGER NOT NULL DEFAULT 0 CHECK (to_group IN (0, 1)),
    chat_id INTEGER,
    text TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'failed', 'skipped')),
    attempts INTEGER NOT NULL DEFAULT 0,
    error_code TEXT,
    error_detail TEXT,
    telegram_message_id INTEGER,
    created_at TEXT NOT NULL,
    sent_at TEXT
);
INSERT INTO telegram_message_old SELECT id, driver_id, booking_id, kind, to_group, chat_id, text, status, attempts,
    error_code, error_detail, telegram_message_id, created_at, sent_at FROM telegram_message;
DROP TABLE telegram_message;
ALTER TABLE telegram_message_old RENAME TO telegram_message;
CREATE INDEX telegram_message_status ON telegram_message (status, id);
CREATE INDEX telegram_message_driver ON telegram_message (driver_id, id);
CREATE INDEX telegram_message_booking ON telegram_message (booking_id, id);
CREATE INDEX telegram_message_sent ON telegram_message (chat_id, telegram_message_id);
ALTER TABLE admin DROP COLUMN notify_employee_bookings;
ALTER TABLE admin DROP COLUMN telegram_linked_at;
ALTER TABLE admin DROP COLUMN telegram_chat_id;
