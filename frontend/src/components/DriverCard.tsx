import type { DriverCardData } from '../api/types'
import { formatWhen } from '../lib/date'
import { bookingFacts, FactText } from './BookingFacts'
import { Avatar } from './Avatar'
import { isUnlinked, UNLINKED_TEXT } from '../lib/drivers'
import { StatusBadge } from './StatusBadge'

interface Props {
  card: DriverCardData
  today: string
  standbyText?: string
  onOpen: (card: DriverCardData, trigger: HTMLElement) => void
}

// Kartu dibagi garis pemisah: identitas driver, keadaan dan pesanan, lalu jadwal berikutnya dan jumlah perjalanan hari ini.
export function DriverCard({ card, today, standbyText, onOpen }: Props) {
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
          <Avatar name={driver.name} />
          <span className="driver-card__who">
            <span className="driver-card__name">{driver.name}</span>
            <span className="driver-card__vehicle">{driver.vehicle_type} · {driver.vehicle_plate}</span>
          </span>
        </span>
        <LiveBody card={card} standbyText={standbyText} />
        <span className="driver-card__foot">
          {card.state === 'cuti' ? (
            <span className="driver-card__line driver-card__line--muted">Tidak bisa dipesan selama Cuti</span>
          ) : (
            <>
              {next && (
                <span className="driver-card__line">
                  <span className="fact__label">Berikutnya:</span> {formatWhen(next.start_at, today).replace(':', '.')} · {next.requester_name}
                </span>
              )}
              <span className="driver-card__line">{card.trip_total ?? 0} perjalanan</span>
            </>
          )}
        </span>
      </button>
    </li>
  )
}

function LiveBody({ card, standbyText }: { card: DriverCardData; standbyText?: string }) {
  const { state, current, running_count } = card
  const more = (running_count ?? 0) - 1
  return (
    <span className="driver-card__body">
      {state && (
        <span className="driver-card__badges">
          <StatusBadge kind={isUnlinked(card) ? 'nonaktif' : state} />
        </span>
      )}
      {state === 'sedang_jalan' && current && (
        <span className="driver-card__facts">
          <span className="driver-card__line">{current.requester_name}</span>
          {bookingFacts(current, { withRequester: false }).map((fact) => (
            <span
              key={fact.key}
              className="driver-card__line"
            >
              <FactText label={`${fact.label}:`}>{fact.value}</FactText>
            </span>
          ))}
          {more > 0 && <span className="driver-card__line">+{more} pesanan berjalan lainnya</span>}
        </span>
      )}
      {state === 'standby' && (isUnlinked(card) ? UNLINKED_TEXT : standbyText) && <span className="driver-card__line">{isUnlinked(card) ? UNLINKED_TEXT : standbyText}</span>}
      {state === 'cuti' && <span className="driver-card__line">Sedang Cuti</span>}
    </span>
  )
}
