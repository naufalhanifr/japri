-- Ditolak bila sudah ada pesan dengan kind baru: kind itu tidak diterima CHECK lama.
CREATE TEMP TABLE migrasi_0007_down_guard (n INTEGER CONSTRAINT down_ditolak_masih_ada_pesan_dengan_kind_baru CHECK (n = 0));
INSERT INTO migrasi_0007_down_guard SELECT COUNT(*) FROM telegram_message
    WHERE kind IN ('booking_confirm_request', 'booking_cancelled_by_driver', 'booking_completed_by_driver');
DROP TABLE migrasi_0007_down_guard;

-- migrate: foreign_keys=off

CREATE TABLE telegram_message_old (
    id INTEGER PRIMARY KEY,
    driver_id INTEGER NOT NULL REFERENCES driver (id),
    booking_id INTEGER NOT NULL REFERENCES booking (id),
    kind TEXT NOT NULL CHECK (kind IN (
        'booking_created', 'booking_updated', 'booking_cancelled', 'booking_completed_by_admin', 'booking_confirmed'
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
INSERT INTO telegram_message_old SELECT * FROM telegram_message;
DROP TABLE telegram_message;
ALTER TABLE telegram_message_old RENAME TO telegram_message;
CREATE INDEX telegram_message_status ON telegram_message (status, id);
CREATE INDEX telegram_message_driver ON telegram_message (driver_id, id);
CREATE INDEX telegram_message_booking ON telegram_message (booking_id, id);
CREATE INDEX telegram_message_sent ON telegram_message (chat_id, telegram_message_id);

-- Buang kolom pembatalan lewat pembangunan ulang booking (end_at tetap boleh NULL, itu urusan 0006).
CREATE TABLE booking_old (
    id INTEGER PRIMARY KEY,
    driver_id INTEGER NOT NULL REFERENCES driver (id),
    requester_name TEXT NOT NULL CHECK (length(requester_name) BETWEEN 1 AND 100),
    division_id INTEGER NOT NULL REFERENCES division (id),
    destination TEXT NOT NULL CHECK (length(destination) BETWEEN 1 AND 200),
    notes TEXT CHECK (notes IS NULL OR length(notes) BETWEEN 1 AND 500),
    schedule_type TEXT NOT NULL CHECK (schedule_type IN ('per_jam', 'full_day')),
    start_at TEXT NOT NULL,
    end_at TEXT,
    status TEXT NOT NULL CHECK (status IN ('pending', 'active', 'completed', 'cancelled')),
    source TEXT NOT NULL DEFAULT 'web' CHECK (source IN ('web', 'telegram_group')),
    ack_at TEXT,
    completed_at TEXT,
    cancelled_at TEXT,
    created_by_admin_id INTEGER NOT NULL REFERENCES admin (id),
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    CHECK (end_at IS NULL OR end_at > start_at)
);
INSERT INTO booking_old (id, driver_id, requester_name, division_id, destination, notes, schedule_type, start_at, end_at,
    status, source, ack_at, completed_at, cancelled_at, created_by_admin_id, created_at, updated_at)
SELECT id, driver_id, requester_name, division_id, destination, notes, schedule_type, start_at, end_at,
    status, source, ack_at, completed_at, cancelled_at, created_by_admin_id, created_at, updated_at
FROM booking;
DROP TABLE booking;
ALTER TABLE booking_old RENAME TO booking;
CREATE INDEX booking_driver_status_start ON booking (driver_id, status, start_at);
CREATE INDEX booking_division ON booking (division_id);
CREATE INDEX booking_status_start ON booking (status, start_at);
CREATE INDEX booking_range ON booking (start_at, end_at);
CREATE INDEX booking_end ON booking (end_at);
