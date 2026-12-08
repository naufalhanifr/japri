import { useEffect, useId, useRef } from 'react'
import type { AdminBooking, PublicBooking } from '../api/types'
import type { HistoryAction } from '../lib/bookings'
import { formatLongDate, wibParts } from '../lib/date'
import { Avatar } from './Avatar'
import { Button } from './Button'
import { Icon } from './Icon'
import { TripCard, type Trip } from './TripCard'

type Booking = Omit<Trip, 'status'> & Pick<PublicBooking, 'driver'> & { status: AdminBooking['status'] }

// Urutan dan label tombol S27: Tutup, lalu aksi berbahaya, lalu Ubah sebagai aksi utama.
const ORDER: HistoryAction[] = ['complete', 'cancel', 'delete', 'edit']
const LABELS: Record<HistoryAction, string> = { complete: 'Tandai Selesai', cancel: 'Batalkan Pesanan', delete: 'Hapus', edit: 'Ubah Pesanan' }
const VARIANTS = { complete: 'secondary', cancel: 'danger', delete: 'danger', edit: 'primary' } as const

// Detail Pesanan (PRD 19 U5): profil driver, garis, isi seperti Detail Driver, garis, tombol.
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
            <p className="detail__name">{driver.name}</p>
            <p className="detail__vehicle">{driver.vehicle_type} · {driver.vehicle_plate}</p>
          </div>
        </div>

        <div className="detail__content">
          <section className="detail__group">
            <div className="detail__group-head">
              <h3 className="detail__group-title">{formatLongDate(wibParts(booking.start_at).date)}</h3>
            </div>
            <ul className="detail__list">
              <TripCard trip={booking} />
            </ul>
          </section>
        </div>

        <div className="detail__actions">
          <Button variant="secondary" onClick={() => dialogRef.current?.close()}>Tutup</Button>
          {chatHref && <a className="btn btn--secondary" href={chatHref} target="_blank" rel="noopener noreferrer">Chat Driver</a>}
          {ORDER.filter((action) => (actions as HistoryAction[]).includes(action)).map((action) => (
            <Button key={action} variant={VARIANTS[action]} onClick={() => onAction?.(action as A)}>{LABELS[action]}</Button>
          ))}
        </div>
      </div>
    </dialog>
  )
}
