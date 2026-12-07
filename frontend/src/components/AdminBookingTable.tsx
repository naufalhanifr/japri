import type { AdminBooking } from '../api/types'
import { bookingActions, bookingTimeRange, cancelNote, type BookingAction, type HistoryAction } from '../lib/bookings'
import { formatShortDate, wibParts } from '../lib/date'
import { HISTORY_STATUS_LABEL } from '../lib/historyQuery'
import { IconButton } from './IconButton'
import type { IconName } from './Icon'
import { StatusBadge, type StatusKind } from './StatusBadge'

const ACTION_LABELS: Record<HistoryAction, string> = { edit: 'Ubah', cancel: 'Batalkan', complete: 'Tandai selesai', delete: 'Hapus' }
const ACTION_ICONS: Record<HistoryAction, IconName> = { edit: 'edit', cancel: 'close', complete: 'check', delete: 'trash' }

// Satu lencana per baris: "Melewati Jam Selesai" menggantikan "Sedang Jalan" (D6).
const statusKind = (booking: AdminBooking): StatusKind => (booking.status === 'berjalan' && booking.overdue ? 'overdue' : booking.status)

// Tabel booking admin untuk Jadwal Hari Ini dan Riwayat Booking: satu nilai per sel, tanpa teks bertumpuk (ARD 32 D2, D4, D6).
// `history` menambah kolom Tanggal dan memakai istilah status Riwayat (Booking, Sedang Jalan).
export function AdminBookingTable<A extends HistoryAction = BookingAction>({
  bookings,
  categories,
  history = false,
  actionsFor = bookingActions as (booking: AdminBooking) => A[],
  onAction,
  onDetail,
}: {
  bookings: AdminBooking[]
  // id kategori -> nama; kosong bila belum termuat.
  categories: Map<number, string>
  history?: boolean
  // Aksi per baris; Riwayat memberi aksi admin untuk baris selesai dan dibatalkan.
  actionsFor?: (booking: AdminBooking) => A[]
  onAction: (action: A, booking: AdminBooking) => void
  // Detail pesanan (PRD 17 S9): tombol mata di setiap baris bila diisi.
  onDetail?: (booking: AdminBooking) => void
}) {
  return (
    <div className="booking-table-wrap">
      <table className="booking-table">
        <thead>
          <tr>
            <th scope="col" className="col-no">No</th>
            {history && <th scope="col">Tanggal</th>}
            <th scope="col">Jam</th>
            <th scope="col">Driver</th>
            <th scope="col">Pemesan</th>
            <th scope="col">Kategori Tujuan</th>
            <th scope="col" className="col-grow">Tujuan</th>
            <th scope="col">Status</th>
            <th scope="col" className="col-aksi">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {bookings.map((booking, index) => {
            const actions = actionsFor(booking)
            const kind = statusKind(booking)
            const date = wibParts(booking.start_at).date
            const cancelled = cancelNote(booking)
            return (
              <tr key={booking.id} className={kind === 'overdue' ? 'is-overdue' : undefined}>
                <td data-label="No" className="col-no">{index + 1}</td>
                {history && <td data-label="Tanggal">{formatShortDate(date)} {date.slice(0, 4)}</td>}
                <td data-label="Jam" className="booking-table__time">{bookingTimeRange(booking)}</td>
                <td data-label="Driver">{booking.driver.name}</td>
                <td data-label="Pemesan">{booking.requester_name}</td>
                <td data-label="Kategori Tujuan">{(booking.category_id != null && categories.get(booking.category_id)) || '-'}</td>
                <td data-label="Tujuan" className="col-grow">{booking.destination}</td>
                <td data-label="Status" title={cancelled ? [cancelled.by, cancelled.reason && `Alasan: ${cancelled.reason}`].filter(Boolean).join('. ') : undefined}>
                  <StatusBadge kind={kind} label={history && kind in HISTORY_STATUS_LABEL ? HISTORY_STATUS_LABEL[kind as keyof typeof HISTORY_STATUS_LABEL] : undefined} />
                </td>
                <td data-label="Aksi" className="col-aksi">
                  {actions.length === 0 && !onDetail ? (
                    <span className="field__hint">Tidak ada aksi</span>
                  ) : (
                    <span className="booking-table__actions">
                      {onDetail && (
                        <IconButton icon="eye" label={`Detail pesanan ${booking.driver.name} ${bookingTimeRange(booking)}`} onClick={() => onDetail(booking)} />
                      )}
                      {actions.map((action) => (
                        <IconButton
                          key={action}
                          icon={ACTION_ICONS[action]}
                          tone={action === 'cancel' || action === 'delete' ? 'danger' : 'default'}
                          label={`${ACTION_LABELS[action]} pesanan ${booking.driver.name} ${bookingTimeRange(booking)}`}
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
