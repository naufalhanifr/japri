ALTER TABLE admin ADD COLUMN telegram_chat_id INTEGER;
ALTER TABLE admin ADD COLUMN telegram_linked_at TEXT;
ALTER TABLE admin ADD COLUMN notify_employee_bookings INTEGER NOT NULL DEFAULT 0 CHECK (notify_employee_bookings IN (0, 1));

-- Kode tautan admin dan token login /booking: hanya hash yang disimpan, sekali pakai, ada kedaluwarsa.
CREATE TABLE admin_telegram_code (
    id INTEGER PRIMARY KEY,
    admin_id INTEGER NOT NULL REFERENCES admin (id),
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX admin_telegram_code_admin ON admin_telegram_code (admin_id, id);
CREATE TABLE admin_login_token (
    id INTEGER PRIMARY KEY,
    admin_id INTEGER NOT NULL REFERENCES admin (id),
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
);
CREATE INDEX admin_login_token_admin ON admin_login_token (admin_id, id);

-- Salinan pesan ke chat pribadi admin memakai baris outbox yang sama; admin_id terisi pada salinan itu.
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
    sent_at TEXT,
    admin_id INTEGER REFERENCES admin (id)
);
INSERT INTO telegram_message_new (id, driver_id, booking_id, kind, to_group, chat_id, text, status, attempts, error_code,
                                  error_detail, telegram_message_id, created_at, sent_at)
SELECT id, driver_id, booking_id, kind, to_group, chat_id, text, status, attempts, error_code, error_detail,
       telegram_message_id, created_at, sent_at FROM telegram_message;
DROP TABLE telegram_message;
ALTER TABLE telegram_message_new RENAME TO telegram_message;
CREATE INDEX telegram_message_status ON telegram_message (status, id);
CREATE INDEX telegram_message_driver ON telegram_message (driver_id, id);
CREATE INDEX telegram_message_booking ON telegram_message (booking_id, id);
CREATE INDEX telegram_message_sent ON telegram_message (chat_id, telegram_message_id);
