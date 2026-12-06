import { useMemo, useState, type CSSProperties } from 'react'
import type { PublicBooking, PublicDriver } from '../api/types'
import { formatClock, formatHour } from '../lib/date'
import { layoutTimeline } from '../lib/timeline'
import { Avatar } from './Avatar'
import { Icon } from './Icon'
import { StatusBadge } from './StatusBadge'
import { TimelineBar } from './TimelineBar'

const LANE_HEIGHT = 44
const ZOOM_STEPS = [100, 150, 200] as const // ARD 37 H10: langkah 50%, maksimum 200%
const LEGEND = ['berjalan', 'terjadwal', 'selesai', 'overdue'] as const

interface Props {
  drivers: PublicDriver[]
  items: { driver_id: number; bookings: PublicBooking[] }[]
  /** Driver yang sedang Cuti: barisnya diberi pita merah, bukan keterangan kosong. */
  onLeaveIds: ReadonlySet<number>
  date: string
  /** Server clock; the now-line only shows when this falls on `date`. */
  nowIso: string | null
  onOpen: (driverId: number, trigger: HTMLElement) => void
}

export function Timeline({ drivers, items, onLeaveIds, date, nowIso, onOpen }: Props) {
  const [zoom, setZoom] = useState<number>(ZOOM_STEPS[0])
  const layout = useMemo(() => layoutTimeline(items, date, nowIso), [items, date, nowIso])
  const spanHours = layout.endHour - layout.startHour
  const rowById = new Map(layout.rows.map((r) => [r.driverId, r]))
  const style = { '--tl-hours': spanHours, '--tl-zoom': zoom / 100 } as CSSProperties
  const zoomBy = (step: 1 | -1) => setZoom((z) => ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, Math.max(0, ZOOM_STEPS.indexOf(z as (typeof ZOOM_STEPS)[number]) + step))])

  return (
    <section className="panel" aria-labelledby="timeline-title">
      <div className="panel__head">
        <h2 id="timeline-title" className="panel__title">Jadwal Hari Ini</h2>
        <ul className="legend" aria-label="Keterangan warna">
          {LEGEND.map((kind) => (
            <li key={kind}><StatusBadge kind={kind} /></li>
          ))}
        </ul>
      </div>
      <p className="panel__hint">Geser ke samping untuk melihat seluruh jam</p>
      <div className="tl-zoom" role="group" aria-label="Perbesar jadwal (maks 200%)">
        <span className="tl-zoom__label" aria-hidden="true">Perbesar jadwal (maks 200%)</span>
        <button type="button" className="tl-zoom__btn" aria-label="Perkecil jadwal" disabled={zoom === ZOOM_STEPS[0]} onClick={() => zoomBy(-1)}>−</button>
        <output className="tl-zoom__value" aria-live="polite">{zoom}%</output>
        <button type="button" className="tl-zoom__btn" aria-label="Perbesar jadwal" disabled={zoom === ZOOM_STEPS[ZOOM_STEPS.length - 1]} onClick={() => zoomBy(1)}>+</button>
      </div>
      <div className="tl-scroll" role="region" aria-label="Jadwal driver per jam" tabIndex={0}>
        <div className="tl" style={style}>
          <div className="tl-row tl-row--axis">
            <div className="tl-label" />
            <div className="tl-track tl-track--axis">
              {layout.hours.map((hour, index) => (
                <span key={hour} className="tl-hour" style={{ left: `${(index / spanHours) * 100}%` }}>
                  {formatHour(hour)}
                </span>
              ))}
              {layout.nowPct !== null && nowIso && (
                <span className="tl-now-label" style={{ left: `${layout.nowPct}%` }}>{formatClock(nowIso)}</span>
              )}
            </div>
          </div>
          {drivers.map((driver) => {
            const row = rowById.get(driver.id)
            const lanes = row?.lanes ?? []
            const empty = lanes.length === 0
            const onLeave = onLeaveIds.has(driver.id)
            // Jarak atas dan bawah sama dengan kiri dan kanan batang (4 px).
            const height = Math.max(1, lanes.length) * LANE_HEIGHT + 4
            return (
              <div key={driver.id} className="tl-row">
                <div className="tl-label">
                  <Avatar name={driver.name} />
                  <span className="tl-label__name">{driver.name}</span>
                </div>
                <div className="tl-track" style={{ height }}>
                  {onLeave && (
                    <span className="tl-leave">
                      <Icon name="calendar-x" size={16} />
                      Cuti. Tidak bisa dibooking.
                    </span>
                  )}
                  {empty && !onLeave && <span className="tl-empty">Tidak ada jadwal hari ini</span>}
                  {lanes.map((lane, laneIndex) => (
                    <div key={laneIndex} className="tl-lane" style={{ top: 4 + laneIndex * LANE_HEIGHT, height: LANE_HEIGHT - 4 }}>
                      {lane.map((bar) => (
                        <TimelineBar key={bar.booking.id} bar={bar} nowPct={layout.nowPct} onOpen={onOpen} />
                      ))}
                    </div>
                  ))}
                  {layout.nowPct !== null && <span className="tl-now" aria-hidden="true" style={{ left: `${layout.nowPct}%` }} />}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
