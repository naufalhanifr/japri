from . import bookings, messages
from .timeutil import to_db

# Hanya tiga pesan yang masuk grup (ADR-010, default Q7): jawaban driver. Selebihnya ke chat privat driver.
_GROUP_KINDS = ("booking_confirmed", "booking_cancelled_by_driver", "booking_completed_by_driver")


# Salinan ke chat pribadi admin (PRD 16 R2): aksi driver ke semua admin; kejadian booking buatan pegawai ke semua
# admin; booking buatan admin: dibuat dan diubah tetap ke pembuatnya (ARD 27 K3).
_CREATOR_KINDS = ("booking_created", "booking_updated")
_EMPLOYEE_KINDS = _CREATOR_KINDS + ("booking_completed_by_admin",)


class NullNotifier:
    """Tidak mengirim apa pun. Dipakai tes yang tidak menguji pesan; aplikasi memakai OutboxNotifier."""

    def enqueue(self, conn, *, kind, booking_id, driver_id, now, previous=None, before=None, to_group=None,
                copy_admins=False):
        return None


class OutboxNotifier:
    """Menulis baris `telegram_message` di transaksi yang sama dengan perubahan booking. Pengiriman oleh worker."""

    def __init__(self, settings):
        self.group_chat_id = settings.telegram_group_chat_id

    def enqueue(self, conn, *, kind, booking_id, driver_id, now, previous=None, before=None, to_group=None,
                copy_admins=False):
        """Mengembalikan {status, error_code} pesan yang dicatat, atau None bila tidak ada yang dikirim.

        `before`: isi booking sebelum diedit, dipakai pesan pembatalan ke driver lama agar menyebut jadwal yang dulu.
        `previous`: snapshot sebelum edit untuk baris "Berubah:" pada booking_updated.
        """
        row = bookings._get(conn, booking_id)
        if before:
            row = {**dict(row), **before, "division_name": conn.execute(
                "SELECT name FROM division WHERE id = ?", (before["division_id"],)).fetchone()[0]}
        link = conn.execute(
            "SELECT telegram_chat_id, telegram_user_id FROM driver_telegram_link WHERE driver_id = ?", (driver_id,)
        ).fetchone()
        to_group = kind in _GROUP_KINDS if to_group is None else to_group
        changed = self._change_lines(conn, previous, row) if previous else ()
        if to_group:
            text = messages.group_text(kind, row, changed)
            chat_id, error = self.group_chat_id, "group_not_set"
        else:
            text = messages.private_text(kind, row, changed)
            chat_id, error = (link["telegram_chat_id"] if link else None), "not_linked"
        status, error_code = ("pending", None) if chat_id is not None else ("failed", error)
        conn.execute(
            "INSERT INTO telegram_message (driver_id, booking_id, kind, to_group, chat_id, text, status, error_code, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (driver_id, booking_id, kind, int(to_group), chat_id, text, status, error_code, to_db(now)),
        )
        everyone = (to_group and kind in _GROUP_KINDS) or (row["creator_role"] == "employee" and (
            (to_group and kind in _EMPLOYEE_KINDS) or copy_admins))
        if everyone:
            self._copy_to_admins(conn, kind, text, driver_id, booking_id, now, creator=row["created_by_admin_id"])
        elif to_group and kind in _CREATOR_KINDS and row["creator_role"] == "admin":
            self._copy_to_admins(conn, kind, text, driver_id, booking_id, now, only=row["created_by_admin_id"])
        return {"status": status, "error_code": error_code}

    @staticmethod
    def _change_lines(conn, previous, row):
        def name(sql, value):
            hit = conn.execute(sql, (value,)).fetchone() if value is not None else None
            return hit[0] if hit else None

        names = {
            "driver": name("SELECT name FROM driver WHERE id = ?", previous["driver_id"]),
            "division": name("SELECT name FROM division WHERE id = ?", previous["division_id"]),
            "category": name("SELECT name FROM destination_category WHERE id = ?", previous["category_id"]),
        }
        return messages.change_lines(previous, row, names)

    @staticmethod
    def _copy_to_admins(conn, kind, text, driver_id, booking_id, now, only=None, creator=None):
        """Tanpa penerima tidak ada baris dan booking tetap berhasil; kegagalan kirim tampil di daftar pesan.
        Siaran R2 melewati admin yang mematikan notifikasi (PRD 25), kecuali admin pemesan booking itu."""
        recipients = conn.execute(
            "SELECT id, telegram_chat_id FROM admin WHERE (? IS NULL OR id = ?) AND role = 'admin' AND is_active = 1 "
            "AND telegram_chat_id IS NOT NULL AND (? IS NOT NULL OR notify_employee_bookings = 1 OR id IS ?) ORDER BY id",
            (only, only, only, creator)).fetchall()
        for admin in recipients:
            conn.execute(
                "INSERT INTO telegram_message (driver_id, booking_id, kind, to_group, chat_id, text, status, created_at, "
                "admin_id) VALUES (?, ?, ?, 0, ?, ?, 'pending', ?, ?)",
                (driver_id, booking_id, kind, admin["telegram_chat_id"], text, to_db(now), admin["id"]),
            )
