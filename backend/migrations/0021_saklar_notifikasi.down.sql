-- Ditolak bila ada admin yang sudah mematikan notifikasi, supaya pilihannya tidak hilang diam-diam.
CREATE TEMP TABLE migrasi_0021_guard (n INTEGER CONSTRAINT down_ditolak_notifikasi_admin_dimatikan CHECK (n = 0));
INSERT INTO migrasi_0021_guard SELECT COUNT(*) FROM admin WHERE notify_employee_bookings = 0;
DROP TABLE migrasi_0021_guard;
ALTER TABLE admin DROP COLUMN notify_employee_bookings;
ALTER TABLE admin ADD COLUMN notify_employee_bookings INTEGER NOT NULL DEFAULT 0 CHECK (notify_employee_bookings IN (0, 1));
