import type { AdminBooking, TelegramMessage } from '../api/types'
import { formatClock, formatShortDate, inclusiveDays, wibParts } from './date'

export type BookingAction = 'edit' | 'cancel' | 'complete'

// S5: Ubah untuk semua kecuali Dibatalkan, Batalkan untuk yang belum berakhir, Tandai selesai hanya saat Berjalan.
export function bookingActions(booking: AdminBooking): BookingAction[] {
  switch (booking.status) {
    case 'dibatalkan':
      return []
    case 'selesai':
      return ['edit']
    case 'berjalan':
      return ['edit', 'cancel', 'complete']
    default:
      return ['edit', 'cancel']
  }
}

export function bookingTimeRange(booking: AdminBooking): string {
  const start = wibParts(booking.start_at).date
  const end = wibParts(booking.end_at).date
  if (start === end) return `${formatClock(booking.start_at)}-${formatClock(booking.end_at)}`
  return `${formatShortDate(start)} ${formatClock(booking.start_at)} s.d. ${formatShortDate(end)} ${formatClock(booking.end_at)}`
}

// Keterangan kecil di bawah lencana status (S5).
export function bookingStatusNote(booking: AdminBooking, now: number, today: string): string | null {
  if (booking.status === 'menunggu_konfirmasi') {
    return `Menunggu ${Math.max(1, Math.floor((now - Date.parse(booking.created_at)) / 60_000))} menit`
  }
  const start = wibParts(booking.start_at).date
  const end = wibParts(booking.end_at).date
  if (booking.status === 'berjalan' && start !== end) {
    return `Hari ke-${inclusiveDays(start, today)} dari ${inclusiveDays(start, end)}`
  }
  return null
}

const KIND_LABELS: Record<string, string> = {
  booking_created: 'Jadwal baru',
  booking_updated: 'Jadwal diubah',
  booking_cancelled: 'Jadwal dibatalkan',
  booking_completed_by_admin: 'Ditandai selesai oleh admin',
}

export function messageTitle(message: TelegramMessage): string {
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
