-- Alias `cancel` dicadangkan untuk perintah bot /cancel. Berhenti bila sudah dipakai driver.
CREATE TEMP TABLE migrasi_0007_guard (n INTEGER CONSTRAINT migrasi_ditolak_alias_cancel_sudah_dipakai_driver CHECK (n = 0));
INSERT INTO migrasi_0007_guard SELECT COUNT(*) FROM driver WHERE command_alias = 'cancel';
DROP TABLE migrasi_0007_guard;

ALTER TABLE booking ADD COLUMN cancelled_by TEXT CHECK (cancelled_by IN ('admin', 'driver'));
ALTER TABLE booking ADD COLUMN cancel_reason TEXT CHECK (cancel_reason IS NULL OR length(cancel_reason) BETWEEN 1 AND 200);
UPDATE booking SET cancelled_by = 'admin' WHERE status = 'cancelled';

-- CHECK pada kind tidak bisa diubah di tempat, jadi telegram_message dibangun ulang. Kind lama tetap diterima.
CREATE TABLE telegram_message_new (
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
INSERT INTO telegram_message_new SELECT * FROM telegram_message;
DROP TABLE telegram_message;
ALTER TABLE telegram_message_new RENAME TO telegram_message;
CREATE INDEX telegram_message_status ON telegram_message (status, id);
CREATE INDEX telegram_message_driver ON telegram_message (driver_id, id);
CREATE INDEX telegram_message_booking ON telegram_message (booking_id, id);
CREATE INDEX telegram_message_sent ON telegram_message (chat_id, telegram_message_id);
