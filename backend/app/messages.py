"""Teks pesan bot (user flow T1 sampai T6, TG1 sampai TG5). Semua teks HTML dengan nilai pengguna di-escape."""

from html import escape

from .timeutil import WIB, from_db

_DAYS = ("Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des")

ASK_OKE = "Balas /oke untuk menerima jadwal ini."
FIELD_LABELS = {
    "requester_name": "Pemesan",
    "division_id": "Divisi",
    "destination": "Tujuan",
    "notes": "Catatan",
    "schedule_type": "Jenis jadwal",
    "start_at": "Jadwal",
    "end_at": "Jadwal",
}

LINK_OK = "Akun Anda terhubung sebagai {name}. Jadwal tugas akan dikirim ke sini. Setelah tugas selesai, kirim kata <b>Selesai</b>."
LINK_INVALID = "Kode atau tautan ini tidak berlaku. Minta admin membuat tautan baru."
LINK_NOT_LINKED = "Akun ini belum terhubung ke driver mana pun. Minta admin mengirim tautan atau kode untuk Anda."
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
    "Contoh: /{alias} Bandara Halim; 30 Okt 15:30-17:30; Maya; SDM\n"
    "Tanpa jam selesai: /{alias} Bandara Halim; 30 Okt 15:30; Maya; SDM"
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


def _lines(title, booking, extra=(), lead=()):
    lines = [f"<b>{title}</b>", *lead, escape(when(booking)), f"Pemesan: {escape(booking['requester_name'])} ({escape(booking['division_name'])})"]
    lines.append(f"Tujuan: {escape(booking['destination'])}")
    if booking["notes"]:
        lines.append(f"Catatan: {escape(booking['notes'])}")
    return "\n".join(lines + list(extra))


def private_text(kind, booking, changed=()):
    """Pesan ke chat pribadi driver (T2 sampai T5b). Tanpa nomor telepon driver."""
    if kind == "booking_confirm_request":
        return _lines("Jadwal baru, mohon konfirmasi", booking, [ASK_OKE])
    if kind == "booking_created":
        return _lines("Jadwal baru", booking)
    if kind == "booking_cancelled":
        return _lines("Jadwal dibatalkan", booking)
    if kind == "booking_completed_by_admin":
        return _lines("Booking ditandai selesai oleh admin", booking)
    labels = list(dict.fromkeys(FIELD_LABELS[f] for f in changed if f in FIELD_LABELS))
    extra = [f"Berubah: {', '.join(labels)}"] if labels else []
    if booking["status"] == "completed":
        return _lines("Booking selesai diperbarui", booking, extra + ["Booking ini sudah berstatus Selesai."])
    if booking["status"] == "pending":
        return _lines("Jadwal diubah, mohon konfirmasi", booking, [ASK_OKE], lead=extra)
    return _lines("Jadwal diubah", booking, extra)


def summary(booking):
    return f"{escape(when(booking))} · {escape(booking['destination'])}"


def group_text(kind, booking):
    """Pesan bot di grup: jawaban driver (ADR-010). Nama driver tanpa mention, karena grup tidak perlu memanggilnya."""
    who = escape(booking["driver_name"])
    if kind == "booking_confirmed":
        return f"Driver {who} sudah konfirmasi: {summary(booking)}."
    if kind == "booking_completed_by_driver":
        return f"Driver {who} sudah selesai: {summary(booking)}."
    if kind == "booking_cancelled_by_driver":
        return f"Driver {who} membatalkan: {summary(booking)}. Alasan: {escape(booking['cancel_reason'] or '-')}"
    raise ValueError(f"bukan pesan grup: {kind}")


def done_text(booking):
    return DONE.format(what=f"{escape(when(booking))} · {escape(booking['destination'])} · {escape(booking['requester_name'])}")


def button_label(booking):
    start = from_db(booking["start_at"]).astimezone(WIB)
    end = from_db(booking["end_at"]).astimezone(WIB) if booking["end_at"] else None
    if end is None:
        return f"{start:%H:%M} sampai selesai · {booking['destination']} · {booking['requester_name']}"[:60]
    day = "" if start.date() == end.date() else f"{start.day} {_MONTHS[start.month - 1]} "
    return f"{day}{start:%H:%M}–{end:%H:%M} · {booking['destination']} · {booking['requester_name']}"[:60]
