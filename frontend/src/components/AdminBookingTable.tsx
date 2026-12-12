import type { AdminBooking } from '../api/types'
import { ACTION_LABELS, bookingActions, bookingRow, cancelNote, type BookingAction, type HistoryAction } from '../lib/bookings'
import { formatShortDate } from '../lib/date'
import { HISTORY_STATUS_LABEL } from '../lib/historyQuery'
import type { SortState } from '../lib/sort'
import { SortSelect, SortTh } from './Sort'
import { IconButton } from './IconButton'
import type { IconName } from './Icon'
import { StatusBadge } from './StatusBadge'
import { Truncate } from './Truncate'
import { useRowFocus } from '../hooks/useRowFocus'

const ACTION_ICONS: Record<HistoryAction, IconName> = { edit: 'edit', cancel: 'close', complete: 'check', delete: 'trash' }

// Tabel booking admin untuk Jadwal Hari Ini dan Riwayat Booking: satu nilai per sel, tanpa teks bertumpuk (ARD 32 D2, D4, D6).
// Dipakai halaman Pesanan admin; urutan dikerjakan server.
const COLUMNS = [
  { key: 'date', label: 'Tanggal' },
  { key: 'time', label: 'Jam' },
  { key: 'driver', label: 'Driver' },
  { key: 'requester', label: 'Pemesan' },
  { key: 'category', label: 'Kategori Tujuan' },
  { key: 'destination', label: 'Tujuan' },
  { key: 'status', label: 'Status' },
]
const COLUMN_CLASS: Record<string, string> = { date: 'col-date', time: 'col-time', status: 'col-status' }

export function AdminBookingTable<A extends HistoryAction = BookingAction>({
  bookings,
  categories,
  sort,
  onSort,
  actionsFor = bookingActions as (booking: AdminBooking) => A[],
  onAction,
  onDetail,
}: {
  bookings: AdminBooking[]
  // id kategori -> nama; kosong bila belum termuat.
  categories: Map<number, string>
  sort: SortState
  onSort: (sort: SortState) => void
  // Aksi per baris; Riwayat memberi aksi admin untuk baris selesai dan dibatalkan.
  actionsFor?: (booking: AdminBooking) => A[]
  onAction: (action: A, booking: AdminBooking) => void
  // Detail pesanan (PRD 17 S9): tombol mata di setiap baris bila diisi.
  onDetail?: (booking: AdminBooking) => void
}) {
  const rowFocus = useRowFocus(bookings)
  return (
    <div className="booking-table-wrap" {...rowFocus}>
      <SortSelect columns={COLUMNS} sort={sort} onSort={onSort} />
      <table className="booking-table">
        <thead>
          <tr>
            <th scope="col" className="col-no">No</th>
            {COLUMNS.map((column) => <SortTh key={column.key} column={column} sort={sort} onSort={onSort} className={COLUMN_CLASS[column.key]} />)}
            <th scope="col" className="col-aksi">Aksi</th>
          </tr>
        </thead>
        <tbody>
          {bookings.map((booking, index) => {
            const actions = actionsFor(booking)
            const kind = booking.status
            const row = bookingRow(booking)
            const cancelled = cancelNote(booking)
            return (
              <tr key={row.key} data-row-key={row.key}>
                <td data-label="No" className="col-no">{index + 1}</td>
                <td data-label="Tanggal">{formatShortDate(row.date)} {row.date.slice(0, 4)}</td>
                <td data-label="Jam" className="booking-table__time"><Truncate text={row.time} /></td>
                <td data-label="Driver"><Truncate text={booking.driver.name} /></td>
                <td data-label="Pemesan"><Truncate text={booking.requester_name} /></td>
                <td data-label="Kategori Tujuan"><Truncate text={booking.category_name || (booking.category_id != null && categories.get(booking.category_id)) || '-'} /></td>
                <td data-label="Tujuan"><Truncate text={booking.destination} /></td>
                <td data-label="Status" title={cancelled ? [cancelled.by, cancelled.reason && `Alasan: ${cancelled.reason}`].filter(Boolean).join('. ') : undefined}>
                  <StatusBadge kind={kind} label={kind in HISTORY_STATUS_LABEL ? HISTORY_STATUS_LABEL[kind as keyof typeof HISTORY_STATUS_LABEL] : undefined} />
                </td>
                <td data-label="Aksi" className="col-aksi">
                  {actions.length === 0 && !onDetail ? (
                    <span className="field__hint">Tidak ada aksi</span>
                  ) : (
                    <span className="booking-table__actions">
                      {onDetail && (
                        <IconButton icon="eye" label={`Detail pesanan ${booking.driver.name} ${row.label}`} onClick={() => onDetail(booking)} />
                      )}
                      {actions.map((action) => (
                        <IconButton
                          key={action}
                          icon={ACTION_ICONS[action]}
                          tone={action === 'cancel' || action === 'delete' ? 'danger' : 'default'}
                          label={`${ACTION_LABELS[action]} pesanan ${booking.driver.name} ${row.label}`}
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
