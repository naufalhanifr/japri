import type { PublicBooking } from '../api/types'
import { bookingTimeLabel } from '../lib/format'
import { ConfirmDialog } from './ConfirmDialog'

type Booking = Pick<PublicBooking, 'driver' | 'requester_name' | 'destination' | 'start_at' | 'end_at'>

// Detail pesanan (PRD 17 S9). Chat Driver hanya bila chatHref diisi, yaitu saat sudah login; nomor tidak pernah tampil.
export function BookingDetailDialog({ booking, chatHref, onClose }: { booking: Booking; chatHref?: string; onClose: () => void }) {
  return (
    <ConfirmDialog title="Detail pesanan" busy={false} error={null} onCancel={onClose}>
      <div className="booking-summary">
        <p className="booking-summary__title">{booking.driver.name} · {booking.driver.vehicle_type}, {booking.driver.vehicle_plate}</p>
        <p>Jam: {bookingTimeLabel(booking, true)}</p>
        <p>Pemesan: {booking.requester_name}</p>
        <p>Tujuan: {booking.destination}</p>
      </div>
      {chatHref && (
        <p>
          <a className="btn btn--primary" href={chatHref} target="_blank" rel="noopener noreferrer">Chat Driver</a>
        </p>
      )}
      <p className="field__hint">Nomor tidak ditampilkan di browser. Tombol membuka chat WhatsApp dengan driver.</p>
    </ConfirmDialog>
  )
}
