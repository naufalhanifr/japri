const fromEnv = Number(import.meta.env.VITE_POLL_INTERVAL_MS)

export const POLL_INTERVAL_MS = Number.isFinite(fromEnv) && fromEnv >= 1000 ? fromEnv : 30_000
export const MAX_RANGE_DAYS = 31
// Garis waktu Jadwal Hari Ini tetap 00.00 sampai 24.00 (JAPRI-206); jam pesanan di form tetap 01.00 sampai 24.00.
export const TIMELINE_START_HOUR = 0
export const TIMELINE_END_HOUR = 24
export const HISTORY_MAX_RANGE_DAYS = 366
// Daftar admin (Jadwal Hari Ini, Riwayat Booking, Pesan Telegram): 10 baris per halaman (ARD bagian 16, D6 dan D7).
export const PAGE_SIZE = 10
