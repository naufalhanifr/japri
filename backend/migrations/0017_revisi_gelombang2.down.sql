-- Ditolak bila ada jam per hari yang sudah tersimpan: membuangnya membuat pesanan lintas hari kembali ke satu rentang.
CREATE TEMP TABLE migrasi_0017_guard (n INTEGER CONSTRAINT down_ditolak_jam_per_hari_terpakai CHECK (n = 0));
INSERT INTO migrasi_0017_guard SELECT COUNT(*) FROM booking_segment;
DROP TABLE migrasi_0017_guard;

DROP TABLE booking_segment;
ALTER TABLE admin DROP COLUMN is_superadmin;
