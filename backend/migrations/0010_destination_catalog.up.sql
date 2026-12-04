CREATE TABLE destination_category (
    id INTEGER PRIMARY KEY,
    division_id INTEGER NOT NULL REFERENCES division (id),
    name TEXT NOT NULL COLLATE NOCASE CHECK (length(name) BETWEEN 1 AND 100),
    UNIQUE (division_id, name)
);
CREATE TABLE destination_location (
    id INTEGER PRIMARY KEY,
    division_id INTEGER NOT NULL REFERENCES division (id),
    name TEXT NOT NULL COLLATE NOCASE CHECK (length(name) BETWEEN 1 AND 200),
    UNIQUE (division_id, name)
);
ALTER TABLE booking ADD COLUMN category_id INTEGER REFERENCES destination_category (id);
ALTER TABLE booking ADD COLUMN location_id INTEGER REFERENCES destination_location (id);
CREATE INDEX booking_weekly_category ON booking (driver_id, division_id, category_id, status, start_at);
