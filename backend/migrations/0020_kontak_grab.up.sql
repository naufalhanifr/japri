-- PRD 19.1 U19: Link Telegram di profil admin dan satu penanda kontak Grab Bisnis. Hanya menambah.
ALTER TABLE admin ADD COLUMN contact_telegram TEXT;
ALTER TABLE admin ADD COLUMN is_grab_contact INTEGER NOT NULL DEFAULT 0 CHECK (is_grab_contact IN (0, 1));
CREATE UNIQUE INDEX admin_one_grab_contact ON admin (is_grab_contact) WHERE is_grab_contact = 1;
