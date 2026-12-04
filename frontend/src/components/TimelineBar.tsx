import type { CSSProperties } from 'react'
import type { TimelineBar as BarData } from '../lib/timeline'
import { bookingTimeLabel } from '../lib/format'
import { Icon } from './Icon'

const STATUS_TEXT = {
  berjalan: 'Sedang Jalan',
  terjadwal: 'Terjadwal',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
} as const

export function TimelineBar({
  bar,
  nowPct,
  onOpen,
}: {
  bar: BarData
  nowPct: number | null
  onOpen: (driverId: number, trigger: HTMLElement) => void
}) {
  const { booking } = bar
  const status = booking.status
  const timeLabel = bookingTimeLabel(booking)
  const dayText = bar.dayInfo ? `Hari ke-${bar.dayInfo.day} dari ${bar.dayInfo.of}` : null
  const overdueLabel = booking.overdue ? ', melewati jam selesai' : ''
  const accessibleName = [
    `${booking.requester_name}, ${timeLabel}, Tujuan ${booking.destination}`,
    dayText,
    `${STATUS_TEXT[status]}${overdueLabel}`,
  ].filter(Boolean).join(', ')

  const overrunPct =
    booking.overdue && nowPct !== null ? Math.max(0, nowPct - (bar.leftPct + bar.widthPct)) : 0

  // Jarak sama di semua sisi (ARD 16, butir 30): batang tidak menempel ke ujung kiri atau kanan garis waktu.
  const style: CSSProperties = {
    left: `calc(${bar.leftPct}% + var(--tl-inset))`,
    width: `calc(${bar.widthPct}% - 2 * var(--tl-inset))`,
  }
  const classes = `tl-bar tl-bar--${status}`

  return (
    <>
      <button
        type="button"
        className={classes}
        style={style}
        aria-haspopup="dialog"
        aria-label={accessibleName}
        title={accessibleName}
        onClick={(event) => onOpen(booking.driver.id, event.currentTarget)}
      >
        <span className="tl-bar__title">
          <span>{booking.requester_name}</span>
        </span>
        <span className="tl-bar__meta">
          {dayText ? `${dayText} · Tujuan ${booking.destination}` : `${timeLabel} · Tujuan ${booking.destination}`}
        </span>
      </button>
      {overrunPct > 0 && (
        <span
          className="tl-overrun"
          aria-hidden="true"
          style={{ left: `calc(${bar.leftPct + bar.widthPct}% - var(--tl-inset))`, width: `${overrunPct}%` }}
        />
      )}
      {booking.overdue && (
        <span className="tl-flag" aria-hidden="true" style={{ left: `calc(${bar.leftPct + bar.widthPct + overrunPct}% - 10px - var(--tl-inset))` }}>
          <Icon name="overdue" size={14} />
        </span>
      )}
    </>
  )
}
