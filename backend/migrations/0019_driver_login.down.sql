-- Ditolak bila sudah ada akun driver, supaya akun tidak hilang diam-diam.
CREATE TABLE migrasi_0019_guard (x INTEGER CONSTRAINT down_ditolak_akun_driver_tersimpan CHECK (x = 0));
INSERT INTO migrasi_0019_guard SELECT COUNT(*) FROM driver_login;
DROP TABLE migrasi_0019_guard;
DROP TABLE driver_session;
DROP TABLE driver_login;
