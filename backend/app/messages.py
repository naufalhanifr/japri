"""Teks pesan bot (user flow T1 sampai T6, TG1 sampai TG5). Semua teks HTML dengan nilai pengguna di-escape."""

from html import escape

from .timeutil import WIB, from_db

_DAYS = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")
_MONTHS_LONG = ("Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember")

ASK_OKE = "Balas /oke untuk menerima jadwal ini."

LINK_OK = "Akun Anda terhubung sebagai {name}. Jadwal tugas akan dikirim ke sini. Setelah tugas selesai, kirim kata <b>Selesai</b>."
LINK_INVALID = "Kode atau tautan ini tidak berlaku. Minta admin membuat tautan baru."
LINK_NOT_LINKED = "Akun ini belum terhubung ke driver mana pun. Minta admin mengirim tautan atau kode untuk Anda."
LINK_OK_ADMIN = "Akun admin {name} terhubung ke bot. Kirim /booking untuk mendapat tautan masuk ke form booking."
BOOKING_LINK = "Tautan masuk berlaku 5 menit dan hanya bisa dipakai sekali. Jangan diteruskan."
BOOKING_BUTTON = "Buka form booking"
BOOKING_UNAVAILABLE = "Tautan belum bisa dibuat. Hubungi pengelola sistem."
NOT_AVAILABLE = "Perintah ini tidak tersedia untuk akun ini."
LINK_ALREADY = "Akun Anda sudah terhubung sebagai {name}."
LINK_TAKEN = "Akun Telegram ini sudah terhubung ke driver lain."
HELP = "Kirim /oke untuk menerima booking, <b>Selesai</b> untuk menutup booking, atau /cancel dan alasannya untuk membatalkan."
NONE_RUNNING = "Tidak ada booking yang sedang berjalan."
PICK = "Pilih booking yang sudah selesai:"
PICK_MORE = "Masih ada {n} booking berjalan lain. Selesaikan yang di atas dulu, lalu kirim Selesai lagi."
DONE = "Booking selesai: {what}. Terima kasih."
DONE_ALREADY = "Booking ini sudah {state}."
DONE_NOT_STARTED = "Booking ini belum berjalan, jadi belum bisa ditandai selesai."
DONE_PENDING = "Booking ini belum dikonfirmasi, jadi belum bisa ditandai selesai. Kirim /oke untuk menerimanya."
DONE_UNKNOWN = "Booking tidak ditemukan."
GROUP_OVERLAP = "{name} sudah punya booking pada waktu itu. Pilih jam lain atau driver lain."
GROUP_RECORDED = "Booking dicatat untuk {name}: {what}. Menunggu konfirmasi {name} di chat pribadi."
OKE_GROUP = "Konfirmasi dilakukan di chat pribadi dengan bot. Buka chat pribadi, lalu kirim /oke."
OKE_DONE = "Jadwal diterima: {what}. Terima kasih."
OKE_NONE = "Tidak ada booking yang menunggu konfirmasi."
OKE_PICK = "Balas pesan booking yang dimaksud dengan /oke."
OKE_ALREADY = "Booking ini sudah dikonfirmasi."
OKE_CANCELLED = "Booking ini sudah dibatalkan."
OKE_OVERLAP = "Booking ini bentrok dengan booking lain milik Anda. Minta admin mengubah jadwalnya."
CANCEL_OK = "Booking dibatalkan: {what}. Grup sudah diberi tahu."
CANCEL_NEED_REASON = "Tulis alasannya setelah /cancel. Contoh: /cancel Mobil sedang di bengkel"
CANCEL_TOO_LONG = "Alasan maksimal 200 karakter."
CANCEL_NONE = "Tidak ada booking yang bisa dibatalkan."
CANCEL_PICK = "Ada lebih dari satu booking yang bisa dibatalkan. Balas pesan booking yang dimaksud dengan /cancel dan alasannya."
CANCEL_RUNNING = "Booking ini sedang berjalan, jadi tidak bisa dibatalkan. Kirim Selesai jika sudah selesai, atau hubungi admin."
CANCEL_ALREADY = "Booking ini sudah {state}."
CANCEL_REASON_MAX = 200
FORMAT_HINT = (
    "Format: /{alias} tujuan; tanggal jam-mulai[-jam-selesai]; pemesan; Divisi; catatan (boleh kosong)\n"
    "Contoh: /{alias} Bandara Halim; 30 Okt 15:30-17:30; Maya; SDMUK\n"
    "Tanpa jam selesai: /{alias} Bandara Halim; 30 Okt 15:30; Maya; SDMUK"
)


def when(booking):
    start = from_db(booking["start_at"]).astimezone(WIB)
    end = from_db(booking["end_at"]).astimezone(WIB) if booking["end_at"] else None
    full = booking["schedule_type"] == "full_day"
    if end is None:
        return f"{_DAYS[start.weekday()]}, {start.day} {_MONTHS[start.month - 1]} · {start:%H:%M} sampai selesai"
    if start.date() == end.date():
        label = f"{_DAYS[start.weekday()]}, {start.day} {_MONTHS[start.month - 1]}"
        hours = f"{start:%H:%M}–{end:%H:%M}"
        return f"{label} · Full day ({hours})" if full else f"{label} · {hours}"
    def one(dt):
        return f"{_DAYS[dt.weekday()][:3]} {dt.day} {_MONTHS[dt.month - 1]} {dt:%H:%M}"
    span = f"{one(start)} – {one(end)}"
    return f"Full day · {span}" if full else span


def _booking_notice(title, booking, extra=(), ask=False):
    """Format pesan booking (ARD 27 K4). `extra`: baris tambahan seperti Alasan, sebelum garis kedua."""
    start = from_db(booking["start_at"]).astimezone(WIB)
    end = from_db(booking["end_at"]).astimezone(WIB) if booking["end_at"] else None
    hours = f"{start:%H:%M} - {end:%H:%M}" if end else f"{start:%H:%M} - selesai"
    role = "pegawai" if booking["creator_role"] == "employee" else "admin"
    def day(dt):
        return f"{_DAYS[dt.weekday()]}, {dt.day} {_MONTHS_LONG[dt.month - 1]} {dt.year}"

    days = day(start) if end is None or end.date() == start.date() else f"{day(start)} sampai {day(end)}"
    lines = [
        f"<b>{title}</b>",
        "---",
        f"Driver: {escape(booking['driver_name'])}",
        f"Hari: {days}",
        f"Jam: {hours}",
        f"Pemesan: {escape(booking['requester_name'])} ({escape(booking['division_name'])})",
        f"Kategori Tujuan: {escape(booking['category_name'] or '-')}",
        f"Tujuan: {escape(booking['destination'])}",
        f"Catatan: {escape(booking['notes'] or '-')}",
        *extra,
        "---",
        f"Pembuat: {escape(booking['admin_name'] or 'Admin')} ({role})",
    ]
    if ask:
        lines += ["", ASK_OKE]
    return "\n".join(lines)


def _reason(booking):
    return [f"Alasan: {escape(booking['cancel_reason'])}"] if booking["cancel_reason"] else []


def private_text(kind, booking, changed=()):
    """`changed`: baris "Berubah: ..." dari change_lines."""
    """Pesan ke chat pribadi driver (T2 sampai T5b). Tanpa nomor telepon driver."""
    if kind == "booking_confirm_request":
        return _booking_notice("Konfirmasi Booking", booking, ask=True)
    if kind == "booking_created":
        return _booking_notice("Booking Dibuat", booking)
    if kind == "booking_cancelled":
        return _booking_notice("Booking Dibatalkan", booking, _reason(booking))
    if kind == "booking_completed_by_admin":
        return _booking_notice("Booking Selesai", booking)
    if kind == "booking_confirmed":
        return _booking_notice("Jadwal Diterima", booking)
    if booking["status"] == "pending":
        return _booking_notice("Jadwal Diubah, Mohon Konfirmasi", booking, changed, ask=True)
    return _booking_notice("Jadwal Diubah", booking, changed)


def _slot(start_at, end_at, schedule_type):
    start = from_db(start_at).astimezone(WIB)
    end = from_db(end_at).astimezone(WIB) if end_at else None
    hours = f"{start:%H:%M} - {end:%H:%M}" if end else f"{start:%H:%M} - selesai"
    text = f"{start.day} {_MONTHS[start.month - 1]} {start.year} {hours}"
    if end and end.date() != start.date():
        text = (f"{start.day} {_MONTHS[start.month - 1]} {start.year} {start:%H:%M} - "
                f"{end.day} {_MONTHS[end.month - 1]} {end.year} {end:%H:%M}")
    return text


def change_lines(before, after, names):
    """Satu baris per bagian yang berubah (ARD 32 M5). `before`: snapshot lama, `after`: baris booking sekarang,
    `names`: nama lama {driver, division, category} karena snapshot hanya memuat id."""
    pairs = []
    if before["driver_id"] != after["driver_id"]:
        pairs.append(("Driver", names["driver"], after["driver_name"]))
    if before["requester_name"] != after["requester_name"]:
        pairs.append(("Pemesan", before["requester_name"], after["requester_name"]))
    if before["division_id"] != after["division_id"]:
        pairs.append(("Divisi", names["division"], after["division_name"]))
    if before["destination"] != after["destination"]:
        pairs.append(("Tujuan", before["destination"], after["destination"]))
    if before["category_id"] != after["category_id"]:
        pairs.append(("Kategori", names["category"] or "-", after["category_name"] or "-"))
    if (before["start_at"], before["end_at"], before["schedule_type"]) != (
            after["start_at"], after["end_at"], after["schedule_type"]):
        pairs.append(("Jadwal", _slot(before["start_at"], before["end_at"], before["schedule_type"]),
                      _slot(after["start_at"], after["end_at"], after["schedule_type"])))
    if (before["notes"] or None) != (after["notes"] or None):
        pairs.append(("Catatan", before["notes"] or "-", after["notes"] or "-"))
    return [f"Berubah: {label} dari {escape(old)} jadi {escape(new)}" for label, old, new in pairs]


def summary(booking):
    return f"{escape(when(booking))} · {escape(booking['destination'])}"


def group_text(kind, booking, changed=()):
    """Pesan bot di grup dan salinan ke admin: kejadian booking (ARD 27 K4). Tanpa mention driver."""
    if kind == "booking_created":
        return _booking_notice("Booking Dibuat", booking)
    if kind in ("booking_completed_by_admin", "booking_completed_by_driver"):
        return _booking_notice("Booking Selesai", booking)
    if kind == "booking_updated":
        return _booking_notice("Jadwal Diubah", booking, changed)
    if kind == "booking_confirmed":
        return _booking_notice("Jadwal Diterima", booking)
    if kind in ("booking_cancelled", "booking_cancelled_by_driver"):
        return _booking_notice("Booking Dibatalkan", booking, _reason(booking))
    raise ValueError(f"bukan pesan grup: {kind}")


ADMIN_PICK = {"oke": "Pilih booking yang diterima:", "done": "Pilih booking yang sudah selesai:",
              "cancel": "Pilih booking yang dibatalkan:"}
ADMIN_NONE = {"oke": OKE_NONE, "done": NONE_RUNNING, "cancel": CANCEL_NONE}
ADMIN_OK = {"oke": "Jadwal {name} diterima: {what}.", "done": "Booking {name} selesai: {what}.",
            "cancel": "Booking {name} dibatalkan: {what}."}
ADMIN_PICK_MORE = "Masih ada {n} booking lain. Balas pesan booking yang dimaksud, atau kelola lewat web."
REASON_PREFIX = "Alasan: "


def admin_button_label(booking):
    start = from_db(booking["start_at"]).astimezone(WIB)
    return f"{booking['driver_name']} · {start.day} {_MONTHS[start.month - 1]} {start:%H:%M} · {booking['requester_name']}"[:60]


def done_text(booking):
    return DONE.format(what=f"{escape(when(booking))} · {escape(booking['destination'])} · {escape(booking['requester_name'])}")


def button_label(booking):
    start = from_db(booking["start_at"]).astimezone(WIB)
    end = from_db(booking["end_at"]).astimezone(WIB) if booking["end_at"] else None
    if end is None:
        return f"{start:%H:%M} sampai selesai · {booking['destination']} · {booking['requester_name']}"[:60]
    day = "" if start.date() == end.date() else f"{start.day} {_MONTHS[start.month - 1]} "
    return f"{day}{start:%H:%M}–{end:%H:%M} · {booking['destination']} · {booking['requester_name']}"[:60]
