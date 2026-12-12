import type { PublicBooking } from '../api/types'
import { bookingFacts, FactText } from './BookingFacts'
import { StatusBadge, type StatusKind } from './StatusBadge'

export type Trip = Pick<PublicBooking, 'requester_name' | 'division' | 'destination' | 'category_name' | 'notes' | 'start_at' | 'end_at'> & { status: StatusKind; completed_at?: string | null }

// Satu perjalanan di Detail Driver dan Detail Pesanan (PRD 19 U5): pemesan dan status, lalu isinya.
export function TripCard({ trip }: { trip: Trip }) {
  return (
    <li className="detail__item">
      <div className="detail__item-head">
        <span className="detail__destination">{trip.requester_name}</span>
        <span className="detail__badges"><StatusBadge kind={trip.status} /></span>
      </div>
      {bookingFacts(trip, { withRequester: false }).map((fact) => (
        <p key={fact.key} className="detail__line">
          <FactText label={`${fact.label}:`}>{fact.value}</FactText>
        </p>
      ))}
    </li>
  )
}
