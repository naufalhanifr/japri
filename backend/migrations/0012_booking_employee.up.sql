ALTER TABLE booking ADD COLUMN requester_employee_id INTEGER REFERENCES admin (id);
CREATE INDEX booking_requester_employee ON booking (requester_employee_id, start_at);
ALTER TABLE destination_category ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));
ALTER TABLE destination_location ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));
