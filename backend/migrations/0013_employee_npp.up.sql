ALTER TABLE admin ADD COLUMN npp TEXT COLLATE NOCASE
    CHECK (npp IS NULL OR (length(npp) BETWEEN 3 AND 20 AND npp NOT GLOB '*[^A-Za-z0-9.-]*'));
ALTER TABLE admin ADD COLUMN deleted_at TEXT;
UPDATE admin SET npp = 'LEGACY-' || id WHERE role = 'employee';
CREATE UNIQUE INDEX employee_npp_unique ON admin (npp COLLATE NOCASE) WHERE npp IS NOT NULL;
CREATE TRIGGER employee_npp_insert BEFORE INSERT ON admin
WHEN NEW.role = 'employee' AND NEW.npp IS NULL
BEGIN SELECT RAISE(ABORT, 'npp_required'); END;
CREATE TRIGGER employee_npp_update BEFORE UPDATE OF role, npp ON admin
WHEN NEW.role = 'employee' AND NEW.npp IS NULL
BEGIN SELECT RAISE(ABORT, 'npp_required'); END;
