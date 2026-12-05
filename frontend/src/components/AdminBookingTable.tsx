import type { AdminBooking } from '../api/types'
import { bookingActions, bookingStatusNote, bookingTimeRange, cancelNote, type BookingAction } from '../lib/bookings'
import { formatClock, formatShortDate, wibParts } from '../lib/date'
import { HISTORY_STATUS_LABEL } from '../lib/historyQuery'
import { IconButton } from './IconButton'
import type { IconName } from './Icon'
import { StatusBadge, type StatusKind } from './StatusBadge'

const ACTION_LABELS: Record<BookingAction, string> = { edit: 'Ubah', cancel: 'Batalkan', complete: 'Tandai selesai' }
const ACTION_ICONS: Record<BookingAction, IconName> = { edit: 'edit', cancel: 'close', complete: 'check' }

function statusKinds(booking: AdminBooking): StatusKind[] {
  if (booking.status === 'berjalan' && booking.overdue) return ['berjalan', 'overdue']
  return [booking.status]
}

// Tabel booking admin untuk Jadwal Hari Ini dan Riwayat Booking. Warna teks baris sama untuk semua status (butir 7).
// `history`: kolom Tanggal, driver sebagai baris kedua Pemesan (E6), dan istilah status Riwayat (Booking, Sedang Jalan).
export function AdminBookingTable({
  bookings,
  now,
  today,
  history = false,
  onAction,
}: {
  bookings: AdminBooking[]
  now: number
  today: string
  history?: boolean
  onAction: (action: BookingAction, booking: AdminBooking) => void
}) {
  return (
    <div className="booking-table-wrap">
      <table className="booking-table">
        <thead>
          <tr>
            <th scope="col" className="col-no">No</th>
            {history && <th scope="col">Tanggal</th>}
            <th scope="col">Jam</th>
            {!history && <th scope="col">Driver</th>}
            <th scope="col">Pemesan</th>
            <th scope="col">Tujuan</th>
            <th scope="col">Status</th>
            <th scope="col">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {bookings.map((booking, index) => {
            const note = bookingStatusNote(booking, now, today)
            const cancelled = cancelNote(booking)
            const actions = bookingActions(booking)
            const overdue = booking.status === 'berjalan' && booking.overdue
            const date = wibParts(booking.start_at).date
            const time = <td data-label="Jam" className="booking-table__time">{bookingTimeRange(booking)}</td>
            return (
              <tr key={booking.id} className={overdue ? 'is-overdue' : undefined}>
                <td data-label="No" className="col-no">{index + 1}</td>
                {history && <td data-label="Tanggal">{formatShortDate(date)} {date.slice(0, 4)}</td>}
                {time}
                {!history && <td data-label="Driver">{booking.driver.name}</td>}
                <td data-label="Pemesan">
                  {booking.requester_name}
                  {history ? (
                    <span className="booking-table__sub">{booking.driver.name}</span>
                  ) : (
                    <span className="booking-table__sub"><span className="booking-table__division-word">Divisi </span>{booking.division}</span>
                  )}
                </td>
                <td data-label="Tujuan">
                  {booking.destination}
                  {booking.notes && <span className="booking-table__sub">Catatan: {booking.notes}</span>}
                  {overdue && booking.end_at && (
                    <span className="booking-table__warn">
                      Sudah lewat jam selesai {formatClock(booking.end_at)}. Belum ditandai selesai.
                    </span>
                  )}
                  {cancelled?.reason && <span className="booking-table__sub">Alasan: {cancelled.reason}</span>}
                </td>
                <td data-label="Status">
                  <span className="booking-table__badges">
                    {statusKinds(booking).map((kind) => (
                      <StatusBadge
                        key={kind}
                        kind={kind}
                        label={history && kind in HISTORY_STATUS_LABEL ? HISTORY_STATUS_LABEL[kind as keyof typeof HISTORY_STATUS_LABEL] : undefined}
                      />
                    ))}
                  </span>
                  {cancelled && <span className="booking-table__sub">{cancelled.by}</span>}
                  {note && <span className="booking-table__sub">{note}</span>}
                </td>
                <td data-label="Aksi">
                  {actions.length === 0 ? (
                    <span className="booking-table__sub">Tidak ada aksi</span>
                  ) : (
                    <span className="booking-table__actions">
                      {actions.map((action) => (
                        <IconButton
                          key={action}
                          icon={ACTION_ICONS[action]}
                          tone={action === 'cancel' ? 'danger' : 'default'}
                          label={`${ACTION_LABELS[action]} booking ${booking.driver.name} ${bookingTimeRange(booking)}`}
                          onClick={() => onAction(action, booking)}
                        />
                      ))}
                    </span>
                  )}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
