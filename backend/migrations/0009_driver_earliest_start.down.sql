CREATE TEMP TABLE migrasi_0009_guard (n INTEGER CONSTRAINT down_ditolak_jam_mulai_driver_terisi CHECK (n = 0));
INSERT INTO migrasi_0009_guard SELECT COUNT(*) FROM driver WHERE earliest_start_time IS NOT NULL;
DROP TABLE migrasi_0009_guard;
ALTER TABLE driver DROP COLUMN earliest_start_time;
