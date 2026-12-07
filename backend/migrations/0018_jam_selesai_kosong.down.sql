-- Ditolak bila ada hari tanpa jam selesai yang sudah tersimpan: kolom kembali wajib diisi.
CREATE TEMP TABLE migrasi_0018_guard (n INTEGER CONSTRAINT down_ditolak_jam_selesai_kosong CHECK (n = 0));
INSERT INTO migrasi_0018_guard SELECT COUNT(*) FROM booking_segment WHERE end_at IS NULL;
DROP TABLE migrasi_0018_guard;

CREATE TABLE booking_segment_lama (
    id INTEGER PRIMARY KEY,
    booking_id INTEGER NOT NULL REFERENCES booking (id),
    start_at TEXT NOT NULL,
    end_at TEXT NOT NULL,
    CHECK (end_at > start_at)
);
INSERT INTO booking_segment_lama (id, booking_id, start_at, end_at) SELECT id, booking_id, start_at, end_at FROM booking_segment;
DROP TABLE booking_segment;
ALTER TABLE booking_segment_lama RENAME TO booking_segment;
CREATE INDEX booking_segment_booking ON booking_segment (booking_id, start_at);
CREATE INDEX booking_segment_range ON booking_segment (start_at, end_at);
