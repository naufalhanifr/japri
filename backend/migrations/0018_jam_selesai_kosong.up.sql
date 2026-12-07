-- PRD 18 T3: jam selesai boleh kosong pada satu hari pesanan lintas hari. Hari itu tidak memblokir pesanan lain.
CREATE TABLE booking_segment_baru (
    id INTEGER PRIMARY KEY,
    booking_id INTEGER NOT NULL REFERENCES booking (id),
    start_at TEXT NOT NULL,
    end_at TEXT,
    CHECK (end_at IS NULL OR end_at > start_at)
);
INSERT INTO booking_segment_baru (id, booking_id, start_at, end_at) SELECT id, booking_id, start_at, end_at FROM booking_segment;
DROP TABLE booking_segment;
ALTER TABLE booking_segment_baru RENAME TO booking_segment;
CREATE INDEX booking_segment_booking ON booking_segment (booking_id, start_at);
CREATE INDEX booking_segment_range ON booking_segment (start_at, end_at);
