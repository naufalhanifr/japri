-- PRD 16 R4: ganti nama mempertahankan id, jadi riwayat ikut nama baru.
UPDATE division SET name = 'SDMUK' WHERE lower(name) = 'sdm';
UPDATE division SET name = 'MLK' WHERE lower(name) = 'pelayanan';
UPDATE division SET name = 'YANFASKES' WHERE lower(name) = 'yanfaskes';
UPDATE division SET name = 'KEPESERTAAN' WHERE lower(name) = 'kepesertaan';
INSERT INTO division (name, is_active, sort_order)
SELECT 'PMU', 1, (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM division)
WHERE NOT EXISTS (SELECT 1 FROM division WHERE lower(name) = 'pmu');
UPDATE division SET is_active = 1 WHERE lower(name) = 'pmu';

-- R9: hapus lunak riwayat.
ALTER TABLE booking ADD COLUMN deleted_at TEXT;

-- R7: NPP unik hanya di antara pegawai yang belum dihapus.
DROP INDEX employee_npp_unique;
CREATE UNIQUE INDEX employee_npp_unique ON admin (npp COLLATE NOCASE) WHERE npp IS NOT NULL AND deleted_at IS NULL;
