-- Ditolak bila sudah ada link yang diisi admin.
CREATE TEMP TABLE migrasi_0020_guard (n INTEGER CONSTRAINT down_ditolak_link_telegram_admin_terisi CHECK (n = 0));
INSERT INTO migrasi_0020_guard SELECT COUNT(*) FROM admin WHERE contact_telegram IS NOT NULL;
DROP TABLE migrasi_0020_guard;

DROP INDEX admin_one_grab_contact;
ALTER TABLE admin DROP COLUMN is_grab_contact;
ALTER TABLE admin DROP COLUMN contact_telegram;
