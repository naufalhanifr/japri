import type { PublicBooking } from '../api/types'
import { formatClock, formatShortDate, wibParts } from './date'

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const letters = parts.length > 1 ? parts[0][0] + parts[1][0] : (parts[0] ?? '?').slice(0, 2)
  return letters.toUpperCase()
}

export const OPEN_END_PUBLIC = 'sampai selesai'
export const OPEN_END_ADMIN = 'Belum diketahui'

// Rentang jam booking untuk halaman publik. Tanpa jam selesai: "13:00 sampai selesai" (PRD Q8).
export function bookingTimeLabel(booking: Pick<PublicBooking, 'start_at' | 'end_at'>, withDate = false): string {
  const start = wibParts(booking.start_at)
  if (booking.end_at === null) {
    const clock = `${formatClock(booking.start_at)} ${OPEN_END_PUBLIC}`
    return withDate ? `${formatShortDate(start.date)} ${clock}` : clock
  }
  const end = wibParts(booking.end_at)
  if (start.date === end.date) {
    const clock = `${formatClock(booking.start_at)}-${formatClock(booking.end_at)}`
    return withDate ? `${formatShortDate(start.date)} ${clock}` : clock
  }
  return `${formatShortDate(start.date)} ${formatClock(booking.start_at)} - ${formatShortDate(end.date)} ${formatClock(booking.end_at)}`
}
