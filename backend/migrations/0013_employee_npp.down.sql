CREATE TEMP TABLE migrasi_0013_guard (n INTEGER CONSTRAINT down_ditolak_npp_resmi_terisi CHECK (n = 0));
INSERT INTO migrasi_0013_guard SELECT COUNT(*) FROM admin
WHERE role = 'employee' AND (npp COLLATE NOCASE != ('LEGACY-' || id)
    OR email LIKE '%@employee.invalid' OR deleted_at IS NOT NULL);
DROP TABLE migrasi_0013_guard;
DROP TRIGGER employee_npp_update;
DROP TRIGGER employee_npp_insert;
DROP INDEX employee_npp_unique;
ALTER TABLE admin DROP COLUMN npp;
ALTER TABLE admin DROP COLUMN deleted_at;
