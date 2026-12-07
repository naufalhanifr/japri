-- Ditolak bila rollback akan memunculkan lagi riwayat terhapus, menabrak NPP yang sudah dipakai ulang, atau membuang PMU yang dipakai.
CREATE TEMP TABLE migrasi_0016_guard (n INTEGER CONSTRAINT down_ditolak_riwayat_terhapus_npp_ganda_atau_pmu_dipakai CHECK (n = 0));
INSERT INTO migrasi_0016_guard SELECT
    (SELECT COUNT(*) FROM booking WHERE deleted_at IS NOT NULL)
    + (SELECT COUNT(*) FROM (SELECT 1 FROM admin WHERE npp IS NOT NULL GROUP BY npp COLLATE NOCASE HAVING COUNT(*) > 1))
    + (SELECT COUNT(*) FROM division d WHERE d.name = 'PMU' AND (
        EXISTS (SELECT 1 FROM booking WHERE division_id = d.id)
        OR EXISTS (SELECT 1 FROM admin WHERE division_id = d.id)
        OR EXISTS (SELECT 1 FROM destination_category WHERE division_id = d.id)
        OR EXISTS (SELECT 1 FROM destination_location WHERE division_id = d.id)));
DROP TABLE migrasi_0016_guard;

DROP INDEX employee_npp_unique;
CREATE UNIQUE INDEX employee_npp_unique ON admin (npp COLLATE NOCASE) WHERE npp IS NOT NULL;
ALTER TABLE booking DROP COLUMN deleted_at;
DELETE FROM division WHERE name = 'PMU';
UPDATE division SET name = 'SDM' WHERE name = 'SDMUK';
UPDATE division SET name = 'Pelayanan' WHERE name = 'MLK';
UPDATE division SET name = 'Yanfaskes' WHERE name = 'YANFASKES';
UPDATE division SET name = 'Kepesertaan' WHERE name = 'KEPESERTAAN';
