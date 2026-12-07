-- PRD 17 S4: pesanan lintas hari menyimpan jam tiap hari. Pesanan lama (tanpa baris di sini) tetap satu rentang.
CREATE TABLE booking_segment (
    id INTEGER PRIMARY KEY,
    booking_id INTEGER NOT NULL REFERENCES booking (id),
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    CHECK (end_at > start_at)
);
CREATE INDEX booking_segment_booking ON booking_segment (booking_id, start_at);
CREATE INDEX booking_segment_range ON booking_segment (start_at, end_at);

-- PRD 17 S8: superadmin adalah admin biasa dengan tanda ini. Ditetapkan lewat japri-cli set-superadmin.
ALTER TABLE admin ADD COLUMN is_superadmin INTEGER NOT NULL DEFAULT 0 CHECK (is_superadmin IN (0, 1));
