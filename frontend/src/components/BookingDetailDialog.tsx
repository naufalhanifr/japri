import { useEffect, useId, useRef } from 'react'
import type { AdminBooking, PublicBooking } from '../api/types'
import { ACTION_LABELS, type HistoryAction } from '../lib/bookings'
import { formatClock, formatShortDate, wibParts } from '../lib/date'

const formatDay = (iso: string) => {
  const day = wibParts(iso).date
  return `${formatShortDate(day)} ${day.slice(0, 4)}`
}
import { bookingTimeLabel } from '../lib/format'
import { Avatar } from './Avatar'
import { Button } from './Button'
import { FactText } from './BookingFacts'
import { Icon } from './Icon'
import { StatusBadge } from './StatusBadge'

type Booking = Pick<PublicBooking, 'driver' | 'requester_name' | 'division' | 'destination' | 'start_at' | 'end_at' | 'overdue'> & { status: AdminBooking['status'] }

// Detail Pesanan (PRD 18 T9): format sama dengan Detail Driver, isinya satu pesanan yang diklik.
// Chat Driver hanya bila chatHref diisi (saat login). Tombol aksi dikirim induk, yang juga menutup dialog ini.
export function BookingDetailDialog<A extends HistoryAction>({ booking, chatHref, actions = [], onAction, onClose }: {
  booking: Booking
  chatHref?: string
  actions?: A[]
  onAction?: (action: A) => void
  onClose: () => void
}) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const { driver } = booking

  useEffect(() => {
    const dialog = dialogRef.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="detail"
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialogRef.current?.close()
      }}
    >
      <div className="detail__inner">
        <div className="detail__top">
          <h2 id={titleId} className="detail__title">Detail Pesanan</h2>
          <button type="button" className="icon-button" aria-label="Tutup detail" onClick={() => dialogRef.current?.close()}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="detail__who">
          <Avatar name={driver.name} />
          <div className="detail__who-text">
            <p className="detail__name">{driver.name} · {driver.vehicle_type}, {driver.vehicle_plate}</p>
            <p className="detail__vehicle">{booking.requester_name} · Divisi {booking.division}</p>
          </div>
        </div>

        <div className="detail__content">
          <p className="detail__line"><FactText label="Tanggal:">{formatDay(booking.start_at)}</FactText></p>
          <p className="detail__line"><FactText label="Jam:">{bookingTimeLabel(booking, false)}</FactText></p>
          <p className="detail__line"><FactText label="Tujuan:">{booking.destination}</FactText></p>
          <p className="detail__line">
            <FactText label="Status:">
              <span className="detail__badges">
                {booking.overdue && <StatusBadge kind="overdue" />}
                <StatusBadge kind={booking.status} />
              </span>
            </FactText>
          </p>
          {booking.overdue && booking.end_at && (
            <p className="detail__warn">Sudah lewat jam selesai {formatClock(booking.end_at)}. Belum ditandai selesai.</p>
          )}
        </div>

        <div className="detail__actions">
          <Button variant="secondary" onClick={() => dialogRef.current?.close()}>Tutup</Button>
          {actions.map((action) => (
            <Button key={action} variant={action === 'cancel' || action === 'delete' ? 'danger' : 'secondary'} onClick={() => onAction?.(action)}>
              {ACTION_LABELS[action]}
            </Button>
          ))}
          {chatHref && <a className="btn btn--primary" href={chatHref} target="_blank" rel="noopener noreferrer">Chat Driver</a>}
        </div>
      </div>
    </dialog>
  )
}
