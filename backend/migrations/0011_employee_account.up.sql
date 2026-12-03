ALTER TABLE admin ADD COLUMN role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'employee'));
ALTER TABLE admin ADD COLUMN division_id INTEGER REFERENCES division (id);
ALTER TABLE admin ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0 CHECK (must_change_password IN (0, 1));
CREATE INDEX account_role_division ON admin (role, division_id);
