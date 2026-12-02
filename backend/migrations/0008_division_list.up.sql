-- Daftar Divisi resmi (ARD 16, D4). Idempotent: tambah yang belum ada, aktifkan dan urutkan yang sudah ada,
-- nonaktifkan sisanya. Divisi tidak pernah dihapus: booking lama tetap menyimpan Divisinya.
INSERT INTO division (name, is_active, sort_order)
SELECT 'PKP', 1, 1 WHERE NOT EXISTS (SELECT 1 FROM division WHERE lower(name) = lower('PKP'));
INSERT INTO division (name, is_active, sort_order)
SELECT 'Yanfaskes', 1, 2 WHERE NOT EXISTS (SELECT 1 FROM division WHERE lower(name) = lower('Yanfaskes'));
INSERT INTO division (name, is_active, sort_order)
SELECT 'SDM', 1, 3 WHERE NOT EXISTS (SELECT 1 FROM division WHERE lower(name) = lower('SDM'));
INSERT INTO division (name, is_active, sort_order)
SELECT 'Kepesertaan', 1, 4 WHERE NOT EXISTS (SELECT 1 FROM division WHERE lower(name) = lower('Kepesertaan'));
INSERT INTO division (name, is_active, sort_order)
SELECT 'Pelayanan', 1, 5 WHERE NOT EXISTS (SELECT 1 FROM division WHERE lower(name) = lower('Pelayanan'));
UPDATE division SET is_active = 1, sort_order = 1 WHERE lower(name) = lower('PKP');
UPDATE division SET is_active = 1, sort_order = 2 WHERE lower(name) = lower('Yanfaskes');
UPDATE division SET is_active = 1, sort_order = 3 WHERE lower(name) = lower('SDM');
UPDATE division SET is_active = 1, sort_order = 4 WHERE lower(name) = lower('Kepesertaan');
UPDATE division SET is_active = 1, sort_order = 5 WHERE lower(name) = lower('Pelayanan');
UPDATE division SET is_active = 0 WHERE lower(name) NOT IN ('pkp', 'yanfaskes', 'sdm', 'kepesertaan', 'pelayanan');
