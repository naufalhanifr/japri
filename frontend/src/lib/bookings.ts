import type { AdminBooking, AdminBookingsPage, TelegramMessage } from '../api/types'
import { PAGE_SIZE } from '../config'
import { endParts, formatShortDate, inclusiveDays, wibParts } from './date'
import { bookingTimeLabel } from './format'

export type BookingAction = 'edit' | 'cancel' | 'complete'
// Riwayat admin menambah Hapus untuk baris selesai dan dibatalkan (R9).
export type HistoryAction = BookingAction | 'delete'
export const ACTION_LABELS: Record<HistoryAction, string> = { edit: 'Ubah', cancel: 'Batalkan', complete: 'Tandai Selesai', delete: 'Hapus' }

// S5: Ubah untuk semua kecuali Dibatalkan, Batalkan untuk yang belum berakhir, Tandai selesai hanya saat Berjalan.
export function bookingActions(booking: AdminBooking): BookingAction[] {
  switch (booking.status) {
    case 'dibatalkan':
    case 'selesai':
      return []
    case 'berjalan':
      return ['edit', 'cancel', 'complete']
    default:
      return ['edit', 'cancel']
  }
}

// Pesanan Selesai atau Dibatalkan hanya bisa dilihat dan dihapus (PRD 19 U13); baris lain memakai aksi biasa.
export const historyActions = (booking: AdminBooking): HistoryAction[] =>
  booking.status === 'selesai' || booking.status === 'dibatalkan' ? ['delete'] : bookingActions(booking)

// Endpoint pegawai dan driver belum menyaring status: ambil semua halaman lalu saring di sini.
export async function listWithStatus(fetchPage: (page: number, pageSize: number) => Promise<AdminBookingsPage>, status: string, page: number): Promise<AdminBookingsPage> {
  if (!status) return fetchPage(page, PAGE_SIZE)
  const all: AdminBooking[] = []
  for (let cursor = 1; ; cursor += 1) {
    const result = await fetchPage(cursor, 100)
    all.push(...result.items)
    if (result.items.length === 0 || all.length >= result.total) break
  }
  const filtered = all.filter((item) => item.status === status)
  return { items: filtered.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), page, page_size: PAGE_SIZE, total: filtered.length }
}

export const savedToast = (driver: string, count = 1) =>
  count > 1 ? `${count} pesanan dikirim. Menunggu konfirmasi driver.` : `Pesanan dikirim ke ${driver}. Menunggu konfirmasi driver.`

// Jam di tabel admin. Booking lama yang lintas hari tetap tampil dengan kedua tanggalnya (D1).
export function bookingTimeRange(booking: AdminBooking): string {
  return bookingTimeLabel(booking)
}

const isMultiDate = (b: AdminBooking) => b.end_at !== null && endParts(b.end_at).date !== wibParts(b.start_at).date

// Satu baris daftar adalah satu tanggal (PRD 20 V5). `label` membedakan baris perjalanan lintas tanggal untuk pembaca layar.
export function bookingRow(b: AdminBooking) {
  const date = b.row_date ?? wibParts(b.start_at).date
  const time = bookingTimeLabel(b.row_start_at && isMultiDate(b) ? { start_at: b.row_start_at, end_at: b.row_end_at ?? null } : b)
  return { key: `${b.id}:${date}`, date, time, label: isMultiDate(b) ? `${time} ${formatShortDate(date)}` : time }
}

// "23 Nov – 25 Nov" bila perjalanan mencakup beberapa tanggal, selain itu null.
export const multiDateSpan = (b: AdminBooking) =>
  isMultiDate(b) ? `${formatShortDate(wibParts(b.start_at).date)} – ${formatShortDate(endParts(b.end_at!).date)}` : null

// Keterangan kecil di bawah lencana status (S5).
export function bookingStatusNote(booking: AdminBooking, now: number, today: string): string | null {
  if (booking.status === 'menunggu_konfirmasi') {
    return `Menunggu ${Math.max(1, Math.floor((now - Date.parse(booking.created_at)) / 60_000))} menit`
  }
  if (booking.end_at === null) return null
  const start = wibParts(booking.start_at).date
  const end = endParts(booking.end_at).date
  if (booking.status === 'berjalan' && start !== end) {
    return `Hari ke-${inclusiveDays(start, today)} dari ${inclusiveDays(start, end)}`
  }
  return null
}

// "Dibatalkan oleh driver" dengan alasannya; pembatalan admin atau pegawai tidak menyebut pelaku. Alasan hanya ada di API admin (FR-23).
export function cancelNote(booking: AdminBooking): { by: string; reason: string | null } | null {
  if (booking.status !== 'dibatalkan') return null
  return { by: booking.cancelled_by === 'driver' ? 'Dibatalkan oleh driver' : 'Dibatalkan', reason: booking.cancel_reason }
}

const KIND_LABELS: Record<string, string> = {
  booking_created: 'Jadwal baru',
  booking_confirm_request: 'Permintaan konfirmasi',
  booking_updated: 'Jadwal diubah',
  booking_cancelled: 'Jadwal dibatalkan',
  booking_cancelled_by_driver: 'Dibatalkan oleh driver',
  booking_completed_by_admin: 'Ditandai selesai',
  booking_completed_by_driver: 'Ditandai selesai oleh driver',
}

export function messageTitle(message: TelegramMessage): string {
  if (message.recipient === 'admin') return `Admin · ${message.admin?.name ?? '-'}`
  return message.to_group ? 'Grup · Grup Driver' : (message.driver?.name ?? '-')
}

export function messageSummary(message: TelegramMessage): string {
  const kind =
    message.kind === 'booking_confirmed' ? `Konfirmasi ${message.driver?.name ?? ''}`.trim() : (KIND_LABELS[message.kind] ?? message.kind)
  return message.booking ? `${kind} · ${message.booking.destination}` : kind
}

// Alasan gagal untuk admin. `fixInDrivers`: masalahnya di sisi driver, jadi tautkan ke Kelola driver.
export function messageFailure(message: TelegramMessage): { text: string; fixInDrivers: boolean } | null {
  if (message.status !== 'failed') return null
  if (message.error_code === 'not_linked') {
    return { text: 'Driver belum terhubung ke Telegram. Minta driver membuka bot dan menekan Start.', fixInDrivers: true }
  }
  if (message.error_code === 'forbidden') {
    return { text: 'Driver memblokir bot. Minta driver membuka bot dan menekan Start.', fixInDrivers: true }
  }
  if (message.error_code === 'group_not_set') {
    return { text: 'Grup Telegram belum diatur. Pesan ini tidak dikirim ulang otomatis.', fixInDrivers: false }
  }
  return { text: 'Telegram atau jaringan sedang bermasalah. Pesan ini tidak dikirim ulang otomatis.', fixInDrivers: false }
}

// Baris daftar bentrok di S5 dan S6. Booking pending ikut dihitung server, jadi diberi tanda.
export function overlapLine(booking: AdminBooking): string {
  const pending = booking.status === 'menunggu_konfirmasi' ? ' · Menunggu konfirmasi' : ''
  return `${bookingTimeRange(booking)} · ${booking.destination}${pending}`
}
