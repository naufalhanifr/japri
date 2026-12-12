import type { PublicBooking } from '../api/types'
import { TIMELINE_END_HOUR, TIMELINE_START_HOUR } from '../config'
import { endParts, inclusiveDays, wibParts } from './date'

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
  /** Jam per hari (PRD 17 S4): jam segmen ini saja. Null untuk pesanan satu rentang. */
  segment?: { start_at: string; end_at: string } | null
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
  segment: TimelineBar['segment']
}

interface Span { start_at: string; end_at: string | null }

const DAY_MINUTES = 24 * 60
const MIN_BAR_MINUTES = 15

// R6: batang berhenti di selesai sebenarnya; booking berjalan yang lewat jadwal memanjang sampai sekarang.
const barEnd = (booking: PublicBooking, nowIso: string | null) =>
  booking.status === 'selesai' ? booking.completed_at ?? booking.end_at
    : booking.status === 'berjalan' && booking.overdue && nowIso ? nowIso
      : booking.end_at

// Satu batang per segmen (PRD 17 S4). Pesanan tanpa segmen memakai satu rentang start_at sampai selesai.
// Selesai memotong segmen di jam selesai sebenarnya; berjalan yang lewat jadwal memanjang di segmen terakhir sampai sekarang.
function spansOf(b: PublicBooking, nowIso: string | null): Span[] {
  if (!b.segments?.length) return [{ start_at: b.start_at, end_at: barEnd(b, nowIso) }]
  const done = b.status === 'selesai' ? b.completed_at : null
  const overdueNow = b.status === 'berjalan' && b.overdue && nowIso ? nowIso : null
  return b.segments
    .filter((seg) => !done || seg.start_at < done)
    .map((seg, index, all) => {
      let end = done && seg.end_at > done ? done : seg.end_at
      if (overdueNow && index === all.length - 1 && Date.parse(overdueNow) > Date.parse(seg.end_at)) end = overdueNow
      return { start_at: seg.start_at, end_at: end }
    })
}

function clipSpan(booking: PublicBooking, span: Span, date: string, dayInfo: TimelineBar['dayInfo'], segment: TimelineBar['segment']): Clipped | null {
  const start = wibParts(span.start_at)
  const end = span.end_at === null ? null : endParts(span.end_at)
  const endDate = end?.date ?? null
  if ((endDate !== null && endDate < date) || start.date > date) return null
  const clippedStart = start.date < date
  const clippedEnd = end === null || end.date > date
  const from = clippedStart ? 0 : start.minutes
  const ended = clippedEnd ? DAY_MINUTES : end!.minutes
  // Pesanan Selesai di menit yang sama dengan mulainya tetap punya batang selebar MIN_BAR_MINUTES, supaya bisa dilihat dan difokus.
  const to = ended > from ? ended : Math.min(from + MIN_BAR_MINUTES, DAY_MINUTES)
  return { booking, from: to > from ? from : to - MIN_BAR_MINUTES, to, clippedStart, clippedEnd, dayInfo, segment }
}

function clipBooking(booking: PublicBooking, date: string, nowIso: string | null): Clipped[] {
  const spans = spansOf(booking, nowIso)
  const first = wibParts(spans[0].start_at).date
  const lastEnd = spans[spans.length - 1].end_at
  const total = lastEnd === null ? 1 : inclusiveDays(first, endParts(lastEnd).date)
  const dayInfo = total > 1 ? { day: inclusiveDays(first, date), of: total } : null
  const segmented = Boolean(booking.segments?.length)
  return spans.flatMap((span) => {
    const clipped = clipSpan(booking, span, date, dayInfo, segmented && span.end_at ? { start_at: span.start_at, end_at: span.end_at } : null)
    return clipped ? [clipped] : []
  })
}

// `minMinutes`: lebar minimum batang di layar (dalam menit), supaya batang pendek yang bersentuhan pindah lajur.
function packLanes(bars: Clipped[], minMinutes: number): Clipped[][] {
  const lanes: Clipped[][] = []
  const laneEnds: number[] = []
  const sorted = [...bars].sort((a, b) => a.from - b.from || a.to - b.to)
  for (const bar of sorted) {
    const shownEnd = Math.max(bar.to, bar.from + minMinutes)
    const index = laneEnds.findIndex((end) => end <= bar.from)
    if (index === -1) {
      lanes.push([bar])
      laneEnds.push(shownEnd)
    } else {
      lanes[index].push(bar)
      laneEnds[index] = shownEnd
    }
  }
  return lanes
}

export function layoutTimeline(
  items: { driver_id: number; bookings: PublicBooking[] }[],
  date: string,
  nowIso: string | null,
  minBarMinutes = 0,
): TimelineLayout {
  const startHour = TIMELINE_START_HOUR
  const endHour = TIMELINE_END_HOUR
  const windowStart = startHour * 60
  const windowEnd = endHour * 60
  const windowSpan = windowEnd - windowStart

  const perDriver = items.map((item) => ({
    driverId: item.driver_id,
    // Booking sepenuhnya di luar jendela jam tidak punya batang.
    clipped: item.bookings.flatMap((b) => clipBooking(b, date, nowIso)).filter((c) => c.to > windowStart && c.from < windowEnd),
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
      segment: c.segment,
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
      lanes: packLanes(d.clipped, minBarMinutes).map((lane) => lane.map(toBar)),
    })),
    nowPct,
  }
}
