import type { CSSProperties } from 'react'
import type { TimelineBar as BarData } from '../lib/timeline'
import { bookingTimeLabel } from '../lib/format'
import { formatClock } from '../lib/date'

const STATUS_TEXT = {
  berjalan: 'Sedang Jalan',
  terjadwal: 'Terkonfirmasi',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
} as const

export function TimelineBar({
  bar,
  onOpen,
}: {
  bar: BarData
  onOpen: (driverId: number, trigger: HTMLElement) => void
}) {
  const { booking } = bar
  const status = booking.status
  // Pesanan per jam lintas hari: batang menampilkan jam segmennya, bukan rentang seluruh pesanan.
  const timeLabel = bar.segment ? `${formatClock(bar.segment.start_at)} - ${formatClock(bar.segment.end_at)}` : bookingTimeLabel(booking)
  const dayText = bar.dayInfo ? `Hari ke-${bar.dayInfo.day} dari ${bar.dayInfo.of}` : null
  const overdueLabel = booking.overdue ? ', melewati jam selesai' : ''
  const accessibleName = [
    `${booking.requester_name}, ${timeLabel}, Tujuan ${booking.destination}`,
    dayText,
    `${STATUS_TEXT[status]}${overdueLabel}`,
  ].filter(Boolean).join(', ')

  // Jarak sama di semua sisi (ARD 16, butir 30): batang tidak menempel ke ujung kiri atau kanan garis waktu.
  const style: CSSProperties = {
    left: `calc(${bar.leftPct}% + var(--tl-inset))`,
    width: `calc(${bar.widthPct}% - 2 * var(--tl-inset))`,
  }
  // Satu gaya per status (PRD 18 T7): pesanan yang lewat jam selesai oranye, apa pun status lainnya.
  const classes = `tl-bar tl-bar--${booking.overdue && status === 'berjalan' ? 'overdue' : status}`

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
          {dayText && !bar.segment ? `${dayText} · Tujuan ${booking.destination}` : `${timeLabel} · Tujuan ${booking.destination}`}
        </span>
      </button>
    </>
  )
}
