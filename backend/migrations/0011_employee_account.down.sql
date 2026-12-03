CREATE TEMP TABLE migrasi_0011_guard (n INTEGER CONSTRAINT down_ditolak_akun_pegawai_tersimpan CHECK (n = 0));
INSERT INTO migrasi_0011_guard SELECT COUNT(*) FROM admin WHERE role = 'employee';
DROP TABLE migrasi_0011_guard;
DROP INDEX account_role_division;
ALTER TABLE admin DROP COLUMN must_change_password;
ALTER TABLE admin DROP COLUMN division_id;
ALTER TABLE admin DROP COLUMN role;
