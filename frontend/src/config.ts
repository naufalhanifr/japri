const fromEnv = Number(import.meta.env.VITE_POLL_INTERVAL_MS)

export const POLL_INTERVAL_MS = Number.isFinite(fromEnv) && fromEnv >= 1000 ? fromEnv : 30_000
export const MAX_RANGE_DAYS = 31
// Garis waktu Jadwal Hari Ini tetap 06.00 sampai 24.00 (ARD bagian 16, D9).
export const TIMELINE_START_HOUR = 6
export const TIMELINE_END_HOUR = 24
// Jam kerja driver untuk Full day. Server memakai nilai yang sama (JAPRI_WORK_START dan JAPRI_WORK_END, bawaan 07:30 dan 17:00);
// belum ada endpoint untuk membacanya, jadi ubah di sini bila konfigurasi server diubah.
export const WORK_START = '07:30'
export const WORK_END = '17:00'
export const HISTORY_MAX_RANGE_DAYS = 366
// Daftar admin (Jadwal Hari Ini, Riwayat Booking, Pesan Telegram): 10 baris per halaman (ARD bagian 16, D6 dan D7).
export const PAGE_SIZE = 10
