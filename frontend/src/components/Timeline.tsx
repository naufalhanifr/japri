import { useEffect, useMemo, useRef, useState, type CSSProperties, type TouchEvent } from 'react'
import type { PublicBooking, PublicDriver } from '../api/types'
import { formatClock, formatHour } from '../lib/date'
import { layoutTimeline } from '../lib/timeline'
import { Avatar } from './Avatar'
import { Icon } from './Icon'
import { StatusBadge } from './StatusBadge'
import { TimelineBar } from './TimelineBar'

// Satu lajur setinggi baris Figma (56 px): batang 44 px dengan jarak 6 px di atas dan bawah.
const LANE_HEIGHT = 56
const ZOOM_MIN = 20
const ZOOM_MAX = 200
const ZOOM_STEP = 20
const MIN_BAR_PX = 28
const clampZoom = (zoom: number) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, zoom))
const fingerGap = ({ touches }: TouchEvent) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY)
const LEGEND = ['menunggu_konfirmasi', 'terjadwal', 'berjalan', 'selesai'] as const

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
  const [zoom, setZoom] = useState(100)
  const scrollRef = useRef<HTMLDivElement>(null)
  const pinch = useRef<{ gap: number; zoom: number } | null>(null)
  // Batang selebar minimal 28 px (dashboard.css .tl-bar); pada zoom kecil itu lebih dari 15 menit. 128 px per jam: lebar jam terkecil di CSS.
  const minBarMinutes = Math.ceil(MIN_BAR_PX / ((128 * zoom) / 100 / 60))
  const layout = useMemo(() => layoutTimeline(items, date, nowIso, minBarMinutes), [items, date, nowIso, minBarMinutes])
  const spanHours = layout.endHour - layout.startHour
  const rowById = new Map(layout.rows.map((r) => [r.driverId, r]))
  const style = { '--tl-hours': spanHours, '--tl-zoom': zoom / 100 } as CSSProperties
  const zoomBy = (step: number) => setZoom((z) => clampZoom(z + step))

  // Jadwal dibuka pada jam sekarang. Hanya saat pertama tampil: pembaruan berkala tidak menimpa geseran pengguna.
  useEffect(() => {
    const scroll = scrollRef.current
    const now = scroll?.querySelector<HTMLElement>('.tl-now')
    if (!scroll || !now) return
    const label = scroll.querySelector<HTMLElement>('.tl-label')?.offsetWidth ?? 0
    // now.offsetLeft dihitung dari jalur, yang bergeser selebar ruang label 01:00.
    const gutter = parseFloat(getComputedStyle(now.parentElement!).marginLeft) || 0
    scroll.scrollLeft = gutter + now.offsetLeft - (scroll.clientWidth - label) / 2
  }, [])

  return (
    <section className="panel tl-panel" aria-labelledby="timeline-title">
      <div className="tl-head">
        <h2 id="timeline-title" className="panel__title panel__title--card">Jadwal Hari Ini</h2>
        <div className="tl-zoom">
          <button type="button" className="tl-zoom__btn" aria-label="Perkecil jadwal" disabled={zoom <= ZOOM_MIN} onClick={() => zoomBy(-ZOOM_STEP)}>−</button>
          <output className="tl-zoom__value" aria-label="Zoom jadwal">{zoom}%</output>
          <button type="button" className="tl-zoom__btn" aria-label="Perbesar jadwal" disabled={zoom >= ZOOM_MAX} onClick={() => zoomBy(ZOOM_STEP)}>+</button>
        </div>
      </div>
      <ul className="legend" aria-label="Keterangan Warna">
        {LEGEND.map((kind) => (
          <li key={kind}><StatusBadge kind={kind} /></li>
        ))}
      </ul>
      <div
        ref={scrollRef}
        className="tl-scroll"
        role="region"
        aria-label="Jadwal Driver Per Jam"
        tabIndex={0}
        onTouchStart={(event) => {
          if (event.touches.length === 2) pinch.current = { gap: fingerGap(event), zoom }
        }}
        onTouchMove={(event) => {
          const start = pinch.current
          if (start && event.touches.length === 2) setZoom(clampZoom(Math.round((start.zoom * fingerGap(event)) / start.gap / ZOOM_STEP) * ZOOM_STEP))
        }}
        onTouchEnd={() => { pinch.current = null }}
      >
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
            const height = Math.max(1, lanes.length) * LANE_HEIGHT
            return (
              <div key={driver.id} className="tl-row">
                <div className="tl-label">
                  <Avatar name={driver.name} />
                  <span className="tl-label__name">{driver.name}</span>
                </div>
                <div className="tl-track" style={{ height }}>
                  {onLeave && (
                    <span className="tl-leave">
                      <span className="tl-note">
                        <Icon name="calendar-x" size={16} />
                        Cuti. Tidak bisa dipesan.
                      </span>
                    </span>
                  )}
                  {empty && !onLeave && <span className="visually-hidden">Tidak Ada Jadwal Hari Ini</span>}
                  {lanes.map((lane, laneIndex) => (
                    <div key={laneIndex} className="tl-lane" style={{ top: laneIndex * LANE_HEIGHT, height: LANE_HEIGHT }}>
                      {lane.map((bar) => (
                        <TimelineBar key={bar.booking.id} bar={bar} onOpen={onOpen} />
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
