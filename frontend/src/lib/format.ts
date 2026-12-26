import type { PublicBooking } from '../api/types'
import { endParts, formatClock, formatEndClock, formatShortDate, wibParts } from './date'

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  const first = (word: string, n: number) => Array.from(word).slice(0, n).join('')
  const letters = parts.length > 1 ? first(parts[0], 1) + first(parts[1], 1) : first(parts[0] ?? '?', 2)
  return letters.toUpperCase()
}

export const OPEN_END_PUBLIC = 'selesai'

// Pesanan Selesai menampilkan jam selesai sebenarnya (completed_at), sama dengan batang jadwal (lib/timeline.ts). end_at tetap jam rencana.
export function bookingTimeLabel(plan: Pick<PublicBooking, 'start_at' | 'end_at'> & { status?: string; completed_at?: string | null }, withDate = false): string {
  const booking = { start_at: plan.start_at, end_at: plan.status === 'selesai' && plan.completed_at ? plan.completed_at : plan.end_at }
  const start = wibParts(booking.start_at)
  if (booking.end_at === null) {
    const clock = `${formatClock(booking.start_at)} - ${OPEN_END_PUBLIC}`
    return withDate ? `${formatShortDate(start.date)} ${clock}` : clock
  }
  const end = endParts(booking.end_at)
  if (start.date === end.date) {
    const clock = `${formatClock(booking.start_at)} - ${formatEndClock(booking.end_at)}`
    return withDate ? `${formatShortDate(start.date)} ${clock}` : clock
  }
  return `${formatShortDate(start.date)} ${formatClock(booking.start_at)} - ${formatShortDate(end.date)} ${formatEndClock(booking.end_at)}`
}
