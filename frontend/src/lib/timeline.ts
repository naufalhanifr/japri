import type { PublicBooking } from '../api/types'
import { TIMELINE_END_HOUR, TIMELINE_START_HOUR } from '../config'
import { inclusiveDays, wibParts } from './date'

export interface TimelineBar {
  booking: PublicBooking
  leftPct: number
  widthPct: number
  /** Dimulai sebelum jendela jam atau sebelum hari ini. */
  clippedStart: boolean
  /** Berlanjut melewati jendela jam, hari ini, atau tanpa jam selesai. */
  clippedEnd: boolean
  /** "Hari ke-N dari M" for bookings spanning more than one day, else null. */
  dayInfo: { day: number; of: number } | null
}

export interface TimelineRow {
  driverId: number
  lanes: TimelineBar[][]
}

export interface TimelineLayout {
  startHour: number
  endHour: number
  hours: number[]
  rows: TimelineRow[]
  nowPct: number | null
}

interface Clipped {
  booking: PublicBooking
  from: number
  to: number
  clippedStart: boolean
  clippedEnd: boolean
  dayInfo: TimelineBar['dayInfo']
}

const DAY_MINUTES = 24 * 60

// R6: batang berhenti di selesai sebenarnya; booking berjalan yang lewat jadwal memanjang sampai sekarang.
const barEnd = (booking: PublicBooking, nowIso: string | null) =>
  booking.status === 'selesai' ? booking.completed_at ?? booking.end_at
    : booking.status === 'berjalan' && booking.overdue && nowIso ? nowIso
      : booking.end_at

function clipToDay(booking: PublicBooking, date: string, nowIso: string | null): Clipped | null {
  const start = wibParts(booking.start_at)
  // Tanpa jam selesai booking terus berjalan: batangnya sampai ujung kanan dengan penanda terbuka.
  const endIso = barEnd(booking, nowIso)
  const end = endIso === null ? null : wibParts(endIso)
  const endDate = end?.date ?? null
  if ((endDate !== null && endDate < date) || start.date > date) return null
  const clippedStart = start.date < date
  const clippedEnd = end === null || end.date > date
  const from = clippedStart ? 0 : start.minutes
  const to = clippedEnd ? DAY_MINUTES : end!.minutes
  if (to <= from && !clippedStart && !clippedEnd) return null
  const total = endDate === null ? 1 : inclusiveDays(start.date, endDate)
  const dayInfo = total > 1 ? { day: inclusiveDays(start.date, date), of: total } : null
  return { booking, from, to, clippedStart, clippedEnd, dayInfo }
}

function packLanes(bars: Clipped[]): Clipped[][] {
  const lanes: Clipped[][] = []
  const laneEnds: number[] = []
  const sorted = [...bars].sort((a, b) => a.from - b.from || a.to - b.to)
  for (const bar of sorted) {
    const index = laneEnds.findIndex((end) => end <= bar.from)
    if (index === -1) {
      lanes.push([bar])
      laneEnds.push(bar.to)
    } else {
      lanes[index].push(bar)
      laneEnds[index] = bar.to
    }
  }
  return lanes
}

export function layoutTimeline(
  items: { driver_id: number; bookings: PublicBooking[] }[],
  date: string,
  nowIso: string | null,
): TimelineLayout {
  const startHour = TIMELINE_START_HOUR
  const endHour = TIMELINE_END_HOUR
  const windowStart = startHour * 60
  const windowEnd = endHour * 60
  const windowSpan = windowEnd - windowStart

  const perDriver = items.map((item) => ({
    driverId: item.driver_id,
    clipped: item.bookings.flatMap((b) => {
      const c = clipToDay(b, date, nowIso)
      // Booking sepenuhnya di luar jendela jam tidak punya batang.
      return c && c.to > windowStart && c.from < windowEnd ? [c] : []
    }),
  }))

  const toBar = (c: Clipped): TimelineBar => {
    const from = Math.max(c.from, windowStart)
    const to = Math.min(c.to, windowEnd)
    return {
      booking: c.booking,
      leftPct: ((from - windowStart) / windowSpan) * 100,
      widthPct: (Math.max(to - from, 0) / windowSpan) * 100,
      clippedStart: c.clippedStart || c.from < windowStart,
      clippedEnd: c.clippedEnd || c.to > windowEnd,
      dayInfo: c.dayInfo,
    }
  }

  let nowPct: number | null = null
  if (nowIso) {
    const now = wibParts(nowIso)
    if (now.date === date && now.minutes >= windowStart && now.minutes <= windowEnd) {
      nowPct = ((now.minutes - windowStart) / windowSpan) * 100
    }
  }

  return {
    startHour,
    endHour,
    hours: Array.from({ length: endHour - startHour + 1 }, (_, i) => startHour + i),
    rows: perDriver.map((d) => ({
      driverId: d.driverId,
      lanes: packLanes(d.clipped).map((lane) => lane.map(toBar)),
    })),
    nowPct,
  }
}
