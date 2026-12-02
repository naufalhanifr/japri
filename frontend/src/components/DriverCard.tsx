import type { DriverCardData } from '../api/types'
import { formatClock, formatWhen } from '../lib/date'
import { bookingTimeLabel } from '../lib/format'
import { bookingFacts } from './BookingFacts'
import { Avatar } from './Avatar'
import { StatusBadge } from './StatusBadge'

interface Props {
  card: DriverCardData
  today: string
  onOpen: (card: DriverCardData, trigger: HTMLElement) => void
}

// Kartu dibagi garis pemisah: identitas driver, keadaan dan pesanan, lalu jadwal berikutnya dan jumlah booking belum selesai.
export function DriverCard({ card, today, onOpen }: Props) {
  const { driver, next } = card
  return (
    <li className="driver-card-item">
      <button
        type="button"
        className="driver-card"
        aria-haspopup="dialog"
        onClick={(event) => onOpen(card, event.currentTarget)}
      >
        <span className="driver-card__head">
          <Avatar name={driver.name} state={card.state} />
          <span className="driver-card__who">
            <span className="driver-card__name">{driver.name}</span>
            <span className="driver-card__vehicle">{driver.vehicle_type} · {driver.vehicle_plate}</span>
          </span>
        </span>
        <LiveBody card={card} />
        <span className="driver-card__foot">
          {card.state === 'cuti' && <span>Tidak bisa dipesan selama Cuti</span>}
          {next && <span>Berikutnya {formatWhen(next.start_at, today)} · {next.destination}</span>}
          <span>{card.open_bookings_count} booking belum selesai</span>
        </span>
      </button>
    </li>
  )
}

function LiveBody({ card }: { card: DriverCardData }) {
  const { state, current, running_count } = card
  const more = (running_count ?? 0) - 1
  return (
    <span className="driver-card__body">
      {state && (
        <span className="driver-card__badges">
          <StatusBadge kind={state} />
          {state === 'sedang_jalan' && current?.overdue && <StatusBadge kind="overdue" />}
        </span>
      )}
      {state === 'sedang_jalan' && current && (
        <span className="driver-card__facts">
          {bookingFacts(current, current.overdue && current.end_at ? `${bookingTimeLabel(current)} · Seharusnya selesai ${formatClock(current.end_at)}` : undefined).map((fact) => (
            <span
              key={fact.key}
              className={`driver-card__line${fact.key === 'hours' && current.overdue ? ' driver-card__line--alert' : ''}`}
            >
              {fact.label}: {fact.value}
            </span>
          ))}
          {more > 0 && <span className="driver-card__line driver-card__line--strong">+{more} booking berjalan lainnya</span>}
        </span>
      )}
      {state === 'standby' && (
        <span className="driver-card__line driver-card__line--text">Driver bisa dipesan. Hubungi Alvin lewat telegram untuk memesan.</span>
      )}
      {state === 'cuti' && <span className="driver-card__line driver-card__line--heading">Sedang Cuti</span>}
    </span>
  )
}
