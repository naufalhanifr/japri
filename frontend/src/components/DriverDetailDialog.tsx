import { useEffect, useRef } from 'react'
import type { DriverState, PublicBooking, PublicDriver } from '../api/types'
import { useOpenBookings } from '../hooks/useOpenBookings'
import { formatLongDate, todayWib, wibParts } from '../lib/date'
import { Avatar } from './Avatar'
import { bookingFacts } from './BookingFacts'
import { Button } from './Button'
import { Icon } from './Icon'
import { StatusBadge } from './StatusBadge'

interface Props {
  driver: PublicDriver
  state: DriverState | null
  today?: string
  onClose: () => void
}

export function DriverDetailDialog({ driver, state, today = todayWib(), onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const { state: result, retry } = useOpenBookings(driver.id)

  useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    // showModal() memindahkan fokus ke tombol pertama (Tutup) tanpa ring di judul (ARD bagian 15, butir 6).
    if (!dialog.open) dialog.showModal()
  }, [])

  return (
    <dialog
      ref={dialogRef}
      className="detail"
      aria-label={`Rincian ${driver.name}`}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialogRef.current?.close()
      }}
    >
      <div className="detail__inner">
        <div className="detail__top">
          <button type="button" className="icon-button" aria-label="Tutup rincian" onClick={() => dialogRef.current?.close()}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="detail__who">
          <Avatar name={driver.name} state={state} />
          <div className="detail__who-text">
            <p className="detail__name">{driver.name}</p>
            <p className="detail__vehicle">{driver.vehicle_type} · {driver.vehicle_plate}</p>
          </div>
          {state && <StatusBadge kind={state} />}
        </div>

        <div className="detail__content" aria-live="polite" aria-busy={result.status === 'loading'}>
          {result.status === 'loading' && <DetailSkeleton />}
          {result.status === 'error' && (
            <div className="detail__message" role="alert">
              <p className="detail__message-title">
                {result.error.kind === 'not_found'
                  ? 'Driver tidak ditemukan.'
                  : result.error.kind === 'rate_limited'
                    ? 'Terlalu banyak permintaan. Coba lagi sebentar lagi.'
                    : 'Rincian belum bisa dimuat.'}
              </p>
              <p>
                {result.error.kind === 'not_found'
                  ? 'Driver ini mungkin sudah tidak aktif. Tutup rincian ini dan muat ulang dashboard.'
                  : 'Kartu di belakang tetap utuh.'}
              </p>
              {result.error.kind !== 'not_found' && <Button onClick={retry}>Coba lagi</Button>}
            </div>
          )}
          {result.status === 'ready' && (
            result.data.bookings.length === 0 ? (
              <div className="detail__message">
                <p className="detail__message-title">Tidak Ada Booking yang Belum Selesai</p>
                <p>
                  {state === 'cuti'
                    ? 'Driver ini sedang cuti dan tidak bisa dipesan.'
                    : 'Driver bisa dipesan. Hubungi Alvin lewat telegram untuk memesan.'}
                </p>
              </div>
            ) : (
              <BookingGroups bookings={result.data.bookings} today={today} />
            )
          )}
        </div>

        <div className="detail__actions">
          <Button variant="secondary" onClick={() => dialogRef.current?.close()}>Tutup</Button>
        </div>
      </div>
    </dialog>
  )
}

function BookingGroups({ bookings, today }: { bookings: PublicBooking[]; today: string }) {
  const groups = new Map<string, PublicBooking[]>()
  for (const booking of bookings) {
    const date = wibParts(booking.start_at).date
    groups.set(date, [...(groups.get(date) ?? []), booking])
  }
  return (
    <>
      {[...groups.entries()].map(([date, items]) => (
        <section key={date} className="detail__group">
          <h3 className="detail__group-title">
            {date === today ? `Hari ini · ${formatLongDate(date)}` : formatLongDate(date)}
          </h3>
          <ul className="detail__list">
            {items.map((b) => (
              <li key={b.id} className="detail__item">
                <div className="detail__item-head">
                  <span className="detail__destination">Pemesan: {b.requester_name}</span>
                  <span className="detail__badges">
                    <StatusBadge kind={b.status} label={b.status === 'berjalan' ? 'Sedang Jalan' : undefined} />
                    {b.overdue && <StatusBadge kind="overdue" />}
                  </span>
                </div>
                {bookingFacts(b).filter((fact) => fact.key !== 'requester').map((fact) => (
                  <p key={fact.key} className="detail__line">{fact.label}: {fact.value}</p>
                ))}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

function DetailSkeleton() {
  return (
    <div className="skeleton-stack">
      <span className="skeleton skeleton--line" aria-hidden="true" />
      <span className="skeleton skeleton--block" aria-hidden="true" />
      <span className="skeleton skeleton--block" aria-hidden="true" />
      <span className="visually-hidden">Memuat rincian</span>
    </div>
  )
}
