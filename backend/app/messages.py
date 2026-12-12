"""Teks pesan bot (user flow T1 sampai T6, TG1 sampai TG5). Semua teks HTML dengan nilai pengguna di-escape."""

from datetime import timedelta
from html import escape

from .timeutil import WIB, from_db

_DAYS = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")
_MONTHS_LONG = ("Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember")

ASK_OKE = "Balas /oke untuk menerima jadwal ini, atau /tolak dan alasannya untuk menolak."

LINK_OK = "Akun Anda terhubung sebagai {name}. Jadwal tugas akan dikirim ke sini. Setelah tugas selesai, kirim kata <b>Selesai</b>."
LINK_INVALID = "Kode atau tautan ini tidak berlaku. Minta admin membuat tautan baru."
LINK_NOT_LINKED = "Akun ini belum terhubung ke driver mana pun. Minta admin mengirim tautan atau kode untuk Anda."
LINK_OK_ADMIN = "Akun admin {name} terhubung ke bot. Kirim /pesan untuk mendapat tautan masuk ke form pesanan."
BOOKING_LINK = "Tautan masuk berlaku 5 menit dan hanya bisa dipakai sekali. Jangan diteruskan."
BOOKING_BUTTON = "Buka form pesanan"
BOOKING_UNAVAILABLE = "Tautan belum bisa dibuat. Hubungi pengelola sistem."
NOT_AVAILABLE = "Perintah ini tidak tersedia untuk akun ini."
LINK_ALREADY = "Akun Anda sudah terhubung sebagai {name}."
LINK_TAKEN = "Akun Telegram ini sudah terhubung ke driver lain."
HELP = ("Kirim /jadwal untuk melihat jadwal, /oke untuk menerima pesanan, /tolak dan alasannya untuk menolak, "
        "<b>Selesai</b> untuk menutup pesanan, atau /cancel dan alasannya untuk membatalkan.")
NONE_RUNNING = "Tidak ada pesanan yang sedang berjalan."
PICK = "Pilih pesanan yang sudah selesai:"
PICK_MORE = "Masih ada {n} pesanan berjalan lain. Selesaikan yang di atas dulu, lalu kirim Selesai lagi."
DONE = "Pesanan selesai: {what}. Terima kasih."
DONE_ALREADY = "Pesanan ini sudah {state}."
DONE_NOT_STARTED = "Pesanan ini belum berjalan, jadi belum bisa ditandai selesai."
DONE_PENDING = "Pesanan ini belum dikonfirmasi, jadi belum bisa ditandai selesai. Kirim /oke untuk menerimanya."
DONE_UNKNOWN = "Pesanan tidak ditemukan."
GROUP_OVERLAP = "{name} sudah punya pesanan pada waktu itu. Pilih jam lain atau driver lain."
GROUP_RECORDED = "Pesanan dicatat untuk {name}: {what}. Menunggu konfirmasi {name} di chat pribadi."
OKE_GROUP = "Konfirmasi dilakukan di chat pribadi dengan bot. Buka chat pribadi, lalu kirim /oke."
OKE_DONE = "Jadwal diterima: {what}. Terima kasih."
OKE_NONE = "Tidak ada pesanan yang menunggu konfirmasi."
OKE_PICK = "Balas pesan pesanan yang dimaksud dengan /oke."
OKE_STALE = "Pesan ini sudah tidak berlaku karena jadwal diubah. Balas /oke pada pesan terbaru dari bot."
OKE_PAST = "Jadwal pesanan ini sudah lewat, jadi tidak bisa diterima. Minta admin membuat pesanan baru."
OKE_ALREADY = "Pesanan ini sudah dikonfirmasi."
OKE_CANCELLED = "Pesanan ini sudah dibatalkan."
OKE_WEEKLY = "Anda sudah menerima kategori tujuan ini di tanggal lain pada minggu kerja yang sama. Hubungi admin."
OKE_OVERLAP = "Pesanan ini bentrok dengan pesanan lain milik Anda. Minta admin mengubah jadwalnya."
CANCEL_OK = "Pesanan dibatalkan: {what}. Grup sudah diberi tahu."
CANCEL_NEED_REASON = "Tulis alasannya setelah /cancel. Contoh: /cancel Mobil sedang di bengkel"
CANCEL_TOO_LONG = "Alasan maksimal 200 karakter."
CANCEL_NONE = "Tidak ada pesanan yang bisa dibatalkan."
CANCEL_PICK = "Ada lebih dari satu pesanan yang bisa dibatalkan. Balas pesan pesanan yang dimaksud dengan /cancel dan alasannya."
CANCEL_RUNNING = "Pesanan ini sedang berjalan, jadi tidak bisa dibatalkan. Kirim Selesai jika sudah selesai, atau hubungi admin."
CANCEL_ALREADY = "Pesanan ini sudah {state}."
CANCEL_REASON_MAX = 200
TOLAK_REASON_PREFIX = "Ditolak driver: "
TOLAK_OK = "Pesanan ditolak: {what}. Admin sudah diberi tahu."
TOLAK_NEED_REASON = "Tulis alasannya setelah /tolak. Contoh: /tolak Mobil sedang di bengkel"
TOLAK_TOO_LONG = "Alasan maksimal {n} karakter."
TOLAK_NONE = "Tidak ada pesanan yang menunggu konfirmasi."
TOLAK_PICK = "Balas pesan pesanan yang dimaksud dengan /tolak dan alasannya."
TOLAK_NOT_PENDING = "Pesanan ini sudah tidak menunggu konfirmasi. Untuk yang sudah diterima, kirim /cancel dan alasannya."
JADWAL_NONE = "Tidak ada jadwal hari ini atau mendatang."
JADWAL_MORE = "Dan {n} pesanan lainnya."
FORMAT_HINT = (
    "Format: /{alias} tujuan; tanggal jam-mulai[-jam-selesai]; pemesan; Divisi; catatan (boleh kosong)\n"
    "Contoh: /{alias} Bandara Halim; 30 Okt 15:30-17:30; Maya; SDMUK\n"
    "Tanpa jam selesai: /{alias} Bandara Halim; 30 Okt 15:30; Maya; SDMUK"
)


def _end_of(booking):
    """Selesai berakhir di completed_at (aturan yang sama dengan timeline, JAPRI-199), bukan jam rencana."""
    if booking["status"] == "completed" and booking["completed_at"]:
        return max(from_db(booking["completed_at"]), from_db(booking["start_at"])).astimezone(WIB)
    return from_db(booking["end_at"]).astimezone(WIB) if booking["end_at"] else None


def _clock(end):
    return "24:00" if (end.hour, end.minute) == (0, 0) else f"{end:%H:%M}"


def _last(end):
    """Selesai 00:00 berarti 24:00 hari sebelumnya (PRD 20 V3)."""
    return end - timedelta(minutes=1) if (end.hour, end.minute) == (0, 0) else end


def when(booking):
    start = from_db(booking["start_at"]).astimezone(WIB)
    end = _end_of(booking)
    full = booking["schedule_type"] == "full_day"
    if end is None:
        return f"{_DAYS[start.weekday()]}, {start.day} {_MONTHS[start.month - 1]} · {start:%H:%M} sampai selesai"
    if start.date() == _last(end).date():
        label = f"{_DAYS[start.weekday()]}, {start.day} {_MONTHS[start.month - 1]}"
        hours = f"{start:%H:%M}–{_clock(end)}"
        return f"{label} · Full day ({hours})" if full else f"{label} · {hours}"
    def one(dt):
        return f"{_DAYS[dt.weekday()][:3]} {dt.day} {_MONTHS[dt.month - 1]} {dt:%H:%M}"
    span = f"{one(start)} – {one(end)}"
    return f"Full day · {span}" if full else span


def _booking_notice(title, booking, extra=(), ask=False, hint=None):
    """Format pesan pesanan (ARD 27 K4). `extra`: baris tambahan seperti Alasan, sebelum garis kedua."""
    start = from_db(booking["start_at"]).astimezone(WIB)
    end = _end_of(booking)
    hours = f"{start:%H:%M} - {_clock(end)}" if end else f"{start:%H:%M} - selesai"
    role = "pegawai" if booking["creator_role"] == "employee" else "admin"
    def day(dt):
        return f"{_DAYS[dt.weekday()]}, {dt.day} {_MONTHS_LONG[dt.month - 1]} {dt.year}"

    days = day(start) if end is None or _last(end).date() == start.date() else f"{day(start)} sampai {day(end)}"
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
        lines += ["", ASK_OKE] + ([hint] if hint else [])
    return "\n".join(lines)


REMINDER_TITLE = "Pengingat: Menunggu Konfirmasi"


def reminder_text(booking, others=0):
    hint = "Balas pesan ini agar pesanan yang dijawab tepat."
    if others:
        hint += f"\nMasih ada {others} pesanan lain menunggu konfirmasi."
    return _booking_notice(REMINDER_TITLE, booking, ask=True, hint=hint)


def _reason(booking):
    return [f"Alasan: {escape(booking['cancel_reason'])}"] if booking["cancel_reason"] else []


UPDATED_TITLE = "Pesanan Diubah"
RECONFIRM_TITLE = "Jadwal Diubah, Mohon Konfirmasi"


def schedule_changed(changed):
    """Perubahan tanggal atau jam ada di `changed` sebagai baris "Berubah: Jadwal ..."; yang lain bukan perubahan jadwal."""
    return any(line.startswith("Berubah: Jadwal ") for line in changed)


def private_text(kind, booking, changed=()):
    """`changed`: baris "Berubah: ..." dari change_lines."""
    """Pesan ke chat pribadi driver (T2 sampai T5b). Tanpa nomor telepon driver."""
    if kind == "booking_confirm_request":
        return _booking_notice("Konfirmasi Pesanan", booking, ask=True)
    if kind == "booking_created":
        return _booking_notice("Pesanan Dibuat", booking)
    if kind == "booking_cancelled":
        return _booking_notice("Pesanan Dibatalkan", booking, _reason(booking))
    if kind == "booking_completed_by_admin":
        return _booking_notice("Pesanan Selesai", booking)
    if kind == "booking_confirmed":
        return _booking_notice("Jadwal Diterima", booking)
    if not schedule_changed(changed):
        return _booking_notice(UPDATED_TITLE, booking, changed)  # JAPRI-204: tanpa permintaan /oke
    if booking["status"] == "pending":
        return _booking_notice(RECONFIRM_TITLE, booking, changed, ask=True)
    return _booking_notice("Jadwal Diubah", booking, changed)


def _slot(start_at, end_at, schedule_type):
    start = from_db(start_at).astimezone(WIB)
    end = from_db(end_at).astimezone(WIB) if end_at else None
    hours = f"{start:%H:%M} - {_clock(end)}" if end else f"{start:%H:%M} - selesai"
    text = f"{start.day} {_MONTHS[start.month - 1]} {start.year} {hours}"
    if end and _last(end).date() != start.date():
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
    """Pesan bot di grup dan salinan ke admin: kejadian pesanan (ARD 27 K4). Tanpa mention driver."""
    if kind == "booking_created":
        return _booking_notice("Pesanan Dibuat", booking)
    if kind in ("booking_completed_by_admin", "booking_completed_by_driver"):
        return _booking_notice("Pesanan Selesai", booking)
    if kind == "booking_updated":
        return _booking_notice("Jadwal Diubah" if schedule_changed(changed) else UPDATED_TITLE, booking, changed)
    if kind == "booking_confirmed":
        return _booking_notice("Jadwal Diterima", booking)
    if kind in ("booking_cancelled", "booking_cancelled_by_driver"):
        return _booking_notice("Pesanan Dibatalkan", booking, _reason(booking))
    raise ValueError(f"bukan pesan grup: {kind}")


ADMIN_PICK = {"oke": "Pilih pesanan yang diterima:", "done": "Pilih pesanan yang sudah selesai:",
              "cancel": "Pilih pesanan yang dibatalkan:"}
ADMIN_NONE = {"oke": OKE_NONE, "done": NONE_RUNNING, "cancel": CANCEL_NONE}
ADMIN_OK = {"oke": "Jadwal {name} diterima: {what}.", "done": "Pesanan {name} selesai: {what}.",
            "cancel": "Pesanan {name} dibatalkan: {what}."}
ADMIN_PICK_MORE = "Masih ada {n} pesanan lain. Balas pesan pesanan yang dimaksud, atau kelola lewat web."
REASON_PREFIX = "Alasan: "


def schedule_text(items):
    """Balasan /jadwal (PRD 19 U16). `items`: (booking, label status). Dipotong sebelum batas 4096 Telegram."""
    text = "<b>Jadwal Anda</b>"
    for index, (booking, status) in enumerate(items):
        entry = (f"\n\n{escape(when(booking))}\n"
                 f"Pemesan: {escape(booking['requester_name'])} - {escape(booking['division_name'])}\n"
                 f"Kategori Tujuan: {escape(booking['category_name'] or '-')}\n"
                 f"Tujuan: {escape(booking['destination'])}\n"
                 f"Status: {status}")
        if len(text) + len(entry) > 3900:
            return text + "\n\n" + JADWAL_MORE.format(n=len(items) - index)
        text += entry
    return text


def admin_button_label(booking):
    start = from_db(booking["start_at"]).astimezone(WIB)
    return f"{booking['driver_name']} · {start.day} {_MONTHS[start.month - 1]} {start:%H:%M} · {booking['requester_name']}"[:60]


def done_text(booking):
    return DONE.format(what=f"{escape(when(booking))} · {escape(booking['destination'])} · {escape(booking['requester_name'])}")


def button_label(booking):
    start = from_db(booking["start_at"]).astimezone(WIB)
    end = _end_of(booking)
    if end is None:
        return f"{start:%H:%M} sampai selesai · {booking['destination']} · {booking['requester_name']}"[:60]
    day = "" if start.date() == _last(end).date() else f"{start.day} {_MONTHS[start.month - 1]} "
    return f"{day}{start:%H:%M}–{_clock(end)} · {booking['destination']} · {booking['requester_name']}"[:60]
