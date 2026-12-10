-- PRD 25 V1: saklar notifikasi bot admin, bawaan menyala. Nilai lama tidak pernah dipakai, jadi semua admin mulai menyala.
ALTER TABLE admin DROP COLUMN notify_employee_bookings;
ALTER TABLE admin ADD COLUMN notify_employee_bookings INTEGER NOT NULL DEFAULT 1 CHECK (notify_employee_bookings IN (0, 1));
