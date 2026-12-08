-- PRD 19 U1: login driver. Tabel terpisah dari admin dan session: hanya menambah, dan token driver tidak pernah
-- dikenali route admin atau pegawai. NPP unik lintas admin dan driver_login dijaga aplikasi (auth.npp_taken).
CREATE TABLE driver_login (
    driver_id INTEGER PRIMARY KEY REFERENCES driver (id),
    npp TEXT NOT NULL UNIQUE COLLATE NOCASE
        CHECK (length(npp) BETWEEN 3 AND 20 AND npp NOT GLOB '*[^A-Za-z0-9.-]*'),
    password_hash TEXT NOT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 1 CHECK (must_change_password IN (0, 1)),
    updated_at TEXT NOT NULL
);
CREATE TABLE driver_session (
    token_hash TEXT PRIMARY KEY,
    driver_id INTEGER NOT NULL REFERENCES driver_login (driver_id),
    csrf_token TEXT NOT NULL,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
);
CREATE INDEX driver_session_driver ON driver_session (driver_id);
