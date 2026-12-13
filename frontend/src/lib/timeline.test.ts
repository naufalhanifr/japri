import { describe, expect, it } from 'vitest'
import { booking } from '../test-fixtures'
import { layoutTimeline } from './timeline'

const DAY = '2026-11-24'
const at = (h: number, m = 0, date = DAY) => `${date}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+07:00`
const item = (...bookings: ReturnType<typeof booking>[]) => [{ driver_id: 1, bookings }]

describe('layoutTimeline', () => {
  it('always spans 00:00-24:00 whatever the data (D9)', () => {
    const layout = layoutTimeline(item(booking({ id: 1, start_at: at(9), end_at: at(10) })), DAY, null)
    expect([layout.startHour, layout.endHour]).toEqual([0, 24])
    expect(layout.hours).toHaveLength(25)
    expect(layout.rows[0].lanes[0][0].leftPct).toBeCloseTo((9 / 24) * 100)
    expect(layout.rows[0].lanes[0][0].widthPct).toBeCloseTo((1 / 24) * 100)
  })

  it('clips bookings that start before 00:00 or end after 24:00 and marks the cut', () => {
    const early = layoutTimeline(item(booking({ id: 1, start_at: at(22, 0, '2026-11-23'), end_at: at(3) })), DAY, null).rows[0].lanes[0][0]
    expect(early).toMatchObject({ leftPct: 0, clippedStart: true, clippedEnd: false })
    expect(early.widthPct).toBeCloseTo((3 / 24) * 100)
    const midnight = layoutTimeline(item(booking({ id: 1, start_at: at(0), end_at: at(3) })), DAY, null).rows[0].lanes[0][0]
    expect(midnight).toMatchObject({ leftPct: 0, clippedStart: false })
    const late = layoutTimeline(item(booking({ id: 1, start_at: at(22), end_at: at(2, 0, '2026-11-25') })), DAY, null).rows[0].lanes[0][0]
    expect(late).toMatchObject({ clippedStart: false, clippedEnd: true })
    expect(late.leftPct + late.widthPct).toBeCloseTo(100)
  })

  it('keeps a bar for a Selesai booking finished in the minute it started (JAPRI-203 R1)', () => {
    const done = booking({ id: 1, status: 'selesai', start_at: at(9, 30), end_at: at(10), completed_at: at(9, 30) })
    const lanes = layoutTimeline(item(done), DAY, null).rows[0].lanes
    expect(lanes).toHaveLength(1)
    expect(lanes[0][0].widthPct).toBeCloseTo((15 / 60 / 24) * 100)
    const lateDay = booking({ id: 2, status: 'selesai', start_at: at(23, 59), end_at: at(23, 59), completed_at: at(23, 59) })
    const edge = layoutTimeline(item(lateDay), DAY, null).rows[0].lanes[0][0]
    expect(edge.leftPct + edge.widthPct).toBeCloseTo(100)
  })

  it('splits lanes by the displayed end of a minimum-width bar (JAPRI-203)', () => {
    const a = booking({ id: 1, status: 'selesai', start_at: at(22, 58), end_at: at(22, 58), completed_at: at(22, 58) })
    const b = booking({ id: 2, status: 'selesai', start_at: at(23, 22), end_at: at(23, 22), completed_at: at(23, 22) })
    expect(layoutTimeline(item(a, b), DAY, null).rows[0].lanes).toHaveLength(1)
    // zoom 20%: 28 px = 66 menit, jadi dua batang 24 menit terpisah saling menimpa
    expect(layoutTimeline(item(a, b), DAY, null, 66).rows[0].lanes).toHaveLength(2)
    // zoom 100% dan 200%: 28 px kurang dari 15 menit, pembagian lajur tidak berubah
    expect(layoutTimeline(item(a, b), DAY, null, 14).rows[0].lanes).toHaveLength(1)
    expect(layoutTimeline(item(a, b), DAY, null, 7).rows[0].lanes).toHaveLength(1)
  })

  it('omits a booking that is not on the selected day', () => {
    const layout = layoutTimeline(item(booking({ id: 1, start_at: at(10, 0, '2026-11-25'), end_at: at(11, 0, '2026-11-25') })), DAY, null)
    expect(layout.rows[0].lanes).toHaveLength(0)
  })

  it('runs an open-ended booking from its start to the right edge with an open end', () => {
    const open = layoutTimeline(item(booking({ id: 1, start_at: at(13), end_at: null })), DAY, null).rows[0].lanes[0][0]
    expect(open).toMatchObject({ clippedStart: false, clippedEnd: true, dayInfo: null })
    expect(open.leftPct).toBeCloseTo((13 / 24) * 100)
    expect(open.leftPct + open.widthPct).toBeCloseTo(100)
    expect(layoutTimeline(item(booking({ id: 1, start_at: at(13), end_at: null })), '2026-11-23', null).rows[0].lanes).toHaveLength(0)
  })

  it('stacks overlapping bookings in separate lanes (E8)', () => {
    const layout = layoutTimeline(
      item(
        booking({ id: 1, start_at: at(9), end_at: at(12) }),
        booking({ id: 2, start_at: at(10), end_at: at(11) }),
        booking({ id: 3, start_at: at(12), end_at: at(13) }),
      ),
      DAY,
      null,
    )
    const lanes = layout.rows[0].lanes
    expect(lanes).toHaveLength(2)
    expect(lanes[0].map((b) => b.booking.id)).toEqual([1, 3])
    expect(lanes[1].map((b) => b.booking.id)).toEqual([2])
  })

  it('clips multi-day bookings and labels the day (E9)', () => {
    const multi = booking({ id: 1, start_at: at(10, 0, '2026-11-23'), end_at: at(15, 0, '2026-11-25') })
    const middle = layoutTimeline(item(multi), DAY, null).rows[0].lanes[0][0]
    expect(middle).toMatchObject({ clippedStart: true, clippedEnd: true, leftPct: 0, widthPct: 100 })
    expect(middle.dayInfo).toEqual({ day: 2, of: 3 })
    const first = layoutTimeline(item(multi), '2026-11-23', null).rows[0].lanes[0][0]
    expect(first.dayInfo).toEqual({ day: 1, of: 3 })
    expect(first.clippedStart).toBe(false)
    expect(layoutTimeline(item(multi), '2026-11-26', null).rows[0].lanes).toHaveLength(0)
  })

  it('places the now-line only on the selected date and inside the window', () => {
    const data = item(booking({ id: 1, start_at: at(9), end_at: at(10) }))
    expect(layoutTimeline(data, DAY, at(12, 30))?.nowPct).toBeCloseTo((12.5 / 24) * 100)
    expect(layoutTimeline(data, DAY, at(0, 30)).nowPct).toBeCloseTo((0.5 / 24) * 100)
    expect(layoutTimeline(data, DAY, at(15, 0, '2026-11-25')).nowPct).toBeNull()
    expect(layoutTimeline(data, DAY, null).nowPct).toBeNull()
  })

  it('berhenti di selesai sebenarnya, lebih awal atau lewat jadwal (R6)', () => {
    const early = layoutTimeline(item(booking({ id: 1, status: 'selesai', start_at: at(9), end_at: at(11), completed_at: at(10) })), DAY, null).rows[0].lanes[0][0]
    expect(early.leftPct + early.widthPct).toBeCloseTo((10 / 24) * 100)
    const late = layoutTimeline(item(booking({ id: 1, status: 'selesai', start_at: at(9), end_at: at(11), completed_at: at(12) })), DAY, null).rows[0].lanes[0][0]
    expect(late.leftPct + late.widthPct).toBeCloseTo((12 / 24) * 100)
  })

  it('memanjang sampai sekarang bila berjalan dan lewat jadwal, tetapi tidak sebelum jadwal', () => {
    const now = at(12, 30)
    const overrun = layoutTimeline(item(booking({ id: 1, status: 'berjalan', overdue: true, start_at: at(9), end_at: at(11) })), DAY, now).rows[0].lanes[0][0]
    expect(overrun.leftPct + overrun.widthPct).toBeCloseTo((12.5 / 24) * 100)
    const onTime = layoutTimeline(item(booking({ id: 1, status: 'berjalan', start_at: at(9), end_at: at(11) })), DAY, now).rows[0].lanes[0][0]
    expect(onTime.leftPct + onTime.widthPct).toBeCloseTo((11 / 24) * 100)
  })
})

describe('selesai tengah malam (PRD 20 V3)', () => {
  it('00:00 hari berikutnya berakhir di 24:00 hari ini, tanpa hari kedua', () => {
    const data = item(booking({ id: 1, start_at: at(22), end_at: at(0, 0, '2026-11-25') }))
    const bar = layoutTimeline(data, DAY, null).rows[0].lanes[0][0]
    expect(bar).toMatchObject({ clippedEnd: false, dayInfo: null })
    expect(bar.leftPct + bar.widthPct).toBeCloseTo(100)
    expect(layoutTimeline(data, '2026-11-25', null).rows[0].lanes).toHaveLength(0)
  })
})

describe('layoutTimeline per segmen (PRD 17 S4)', () => {
  const span = (date: string, from: string, to: string) => ({ start_at: at(Number(from.slice(0, 2)), 0, date), end_at: at(Number(to.slice(0, 2)), 0, date) })
  const threeDays = booking({
    id: 5,
    start_at: at(13, 0, '2026-11-23'),
    end_at: at(10, 0, '2026-11-25'),
    segments: [span('2026-11-23', '13', '16'), span('2026-11-24', '08', '12'), span('2026-11-25', '09', '10')],
  })

  it('menggambar satu batang per segmen di hari yang beririsan saja', () => {
    const day24 = layoutTimeline(item(threeDays), '2026-11-24', null).rows[0].lanes.flat()
    expect(day24).toHaveLength(1)
    expect(day24[0].segment).toEqual({ start_at: at(8, 0, '2026-11-24'), end_at: at(12, 0, '2026-11-24') })
    const day23 = layoutTimeline(item(threeDays), '2026-11-23', null).rows[0].lanes.flat()
    expect(day23[0].segment?.end_at).toBe(at(16, 0, '2026-11-23'))
  })

  it('selesai memotong segmen yang mulai sesudah jam selesai sebenarnya', () => {
    const done = { ...threeDays, status: 'selesai' as const, completed_at: at(8, 30, '2026-11-24') }
    expect(layoutTimeline(item(done), '2026-11-25', null).rows[0].lanes.flat()).toHaveLength(0)
    const day24 = layoutTimeline(item(done), '2026-11-24', null).rows[0].lanes.flat()
    expect(day24[0].segment?.end_at).toBe(at(8, 30, '2026-11-24'))
  })
})
