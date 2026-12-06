import { useEffect, useId, useRef } from 'react'
import type { DriverCardData, PublicBooking } from '../api/types'
import { formatClock, formatLongDate, wibParts } from '../lib/date'
import { Avatar } from './Avatar'
import { bookingFacts, FactText } from './BookingFacts'
import { Button } from './Button'
import { Icon } from './Icon'
import { StatusBadge } from './StatusBadge'

interface Props {
  card: DriverCardData
  onClose: () => void
  // Alamat pengalihan Chat Driver; hanya ada bila login. Nomor tidak pernah sampai ke browser.
  chatHref?: string
}

// Detail Driver, juga dipakai untuk klik batang di Jadwal Hari Ini (ARD bagian 17, butir 22).
// Isinya dari `trips` kartu, jadi tidak ada permintaan sendiri dan tidak hilang sampai hari berganti.
export function DriverDetailDialog({ card, onClose, chatHref }: Props) {
  const { driver, state } = card
  const trips = card.trips ?? []
  const dialogRef = useRef<HTMLDialogElement>(null)
  const titleId = useId()

  useEffect(() => {
    const dialog = dialogRef.current
    // showModal() memindahkan fokus ke tombol tutup, tanpa ring bila dibuka dengan mouse (:focus-visible).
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
          <h2 id={titleId} className="detail__title">Detail Driver</h2>
          <button type="button" className="icon-button" aria-label="Tutup detail" onClick={() => dialogRef.current?.close()}>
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

        <div className="detail__content">
          {trips.length === 0 ? (
            <div className="detail__message">
              <p className="detail__message-title">Tidak Ada Perjalanan Hari Ini</p>
              <p>
                {state === 'cuti'
                  ? 'Driver ini sedang cuti dan tidak bisa dipesan.'
                  : 'Driver bisa dipesan. Hubungi Alvin lewat telegram atau Login untuk memesan.'}
              </p>
            </div>
          ) : (
            <TripGroups trips={trips} />
          )}
        </div>

        <div className="detail__actions">
          <Button variant="secondary" onClick={() => dialogRef.current?.close()}>Tutup</Button>
          {chatHref && <a className="btn btn--primary" href={chatHref} target="_blank" rel="noopener noreferrer">Chat Driver</a>}
        </div>
      </div>
    </dialog>
  )
}

// `trips` datang terbaru di atas; kelompok mengikuti hari mulai dan urutannya dipertahankan.
function TripGroups({ trips }: { trips: PublicBooking[] }) {
  const groups = new Map<string, PublicBooking[]>()
  for (const trip of trips) {
    const date = wibParts(trip.start_at).date
    groups.set(date, [...(groups.get(date) ?? []), trip])
  }
  return (
    <>
      {[...groups.entries()].map(([date, items]) => (
        <section key={date} className="detail__group">
          <div className="detail__group-head">
            <h3 className="detail__group-title">{formatLongDate(date)}</h3>
            <p>{items.length} perjalanan</p>
          </div>
          <ul className="detail__list">
            {items.map((trip) => (
              <li key={trip.id} className={`detail__item${trip.overdue ? ' is-overdue' : ''}`}>
                <div className="detail__item-head">
                  <span className="detail__destination">{trip.requester_name}</span>
                  <span className="detail__badges">
                    {trip.overdue && <StatusBadge kind="overdue" />}
                    <StatusBadge kind={trip.status} />
                  </span>
                </div>
                {bookingFacts(trip, { withRequester: false }).map((fact) => (
                  <p key={fact.key} className="detail__line">
                    <FactText label={`${fact.label}:`}>{fact.value}</FactText>
                  </p>
                ))}
                {trip.overdue && trip.end_at && (
                  <p className="detail__warn">Sudah lewat jam selesai {formatClock(trip.end_at)}. Belum ditandai selesai.</p>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}
