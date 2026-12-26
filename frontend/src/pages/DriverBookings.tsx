import { useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { driverRequest } from '../api/driver'
import type { AdminBookingsPage } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { WrongRole } from '../auth/LoginRedirect'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { DateField, Field, SelectField } from '../components/Fields'
import { FilterCard } from '../components/FilterCard'
import { Pagination } from '../components/Pagination'
import { StatusBadge } from '../components/StatusBadge'
import { Truncate } from '../components/Truncate'
import { usePageTitle } from '../hooks/usePageTitle'
import { useResource } from '../hooks/useResource'
import { bookingRow, listWithStatus } from '../lib/bookings'
import { formatShortDate, todayWib } from '../lib/date'
import { defaultWindow, HISTORY_STATUS_LABEL, HISTORY_STATUS_OPTIONS } from '../lib/historyQuery'
import type { SortState } from '../lib/sort'
import { SortSelect, SortTh } from '../components/Sort'

const COLUMNS = [
  { key: 'date', label: 'Tanggal' },
  { key: 'time', label: 'Jam' },
  { key: 'requester', label: 'Pemesan' },
  { key: 'division', label: 'Divisi' },
  { key: 'category', label: 'Kategori Tujuan' },
  { key: 'destination', label: 'Tujuan' },
  { key: 'notes', label: 'Catatan' },
  { key: 'status', label: 'Status' },
]
const COLUMN_CLASS: Record<string, string> = { date: 'col-date', time: 'col-time', division: 'col-phone', notes: 'col-phone', status: 'col-status' }

// Pesanan milik driver yang login (PRD 19 U1): hanya melihat.
export function DriverBookings() {
  const { state } = useAuth()
  if (state.status === 'loading') return <main id="main" className="page" aria-busy="true" />
  if (state.status !== 'driver') return <WrongRole state={state} />
  if (state.driver.must_change_password) return <Navigate to="/ganti-sandi" replace />
  return <DriverBookingList />
}

function DriverBookingList() {
  usePageTitle('Pesanan')
  const today = useMemo(() => todayWib(), [])
  const [range, setRange] = useState(() => defaultWindow(today))
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<SortState>({ key: 'date', order: 'desc' })
  const onSort = (next: SortState) => { setSort(next); setPage(1) }
  const rangeBad = range.from > range.to

  const bookings = useResource(`driver-bookings:${range.from}:${range.to}:${status}:${page}:${sort.key}:${sort.order}`, async (signal) => {
    if (rangeBad) return { items: [], page: 1, page_size: 10, total: 0 } satisfies AdminBookingsPage
    return listWithStatus((cursor, size) => driverRequest<AdminBookingsPage>('/bookings', { signal, params: { page: String(cursor), page_size: String(size), from: range.from, to: range.to, sort: sort.key, order: sort.order } }), status, page)
  })
  const change = (next: { from?: string; to?: string; status?: string }) => {
    setRange((r) => ({ from: next.from ?? r.from, to: next.to ?? r.to }))
    if (next.status !== undefined) setStatus(next.status)
    setPage(1)
  }

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__titles">
        <h1 className="page__title">Pesanan</h1>
        <p className="page__lead page__lead--wide">Hanya pesanan milik Anda.</p>
      </div>
      <FilterCard label="Filter pesanan">
        <Field label="Dari" htmlFor="driver-dari">
          <DateField id="driver-dari" labelId="driver-dari-label" value={range.from} today={today} onChange={(from) => change({ from })} />
        </Field>
        <Field label="Sampai" htmlFor="driver-sampai">
          <DateField id="driver-sampai" labelId="driver-sampai-label" value={range.to} today={today} onChange={(to) => change({ to })} />
        </Field>
        <Field label="Status" htmlFor="driver-status">
          <SelectField id="driver-status" labelId="driver-status-label" value={status} options={HISTORY_STATUS_OPTIONS} placeholder="Semua" onChange={(value) => change({ status: value })} />
        </Field>
      </FilterCard>
      {rangeBad && <p className="field__error" role="alert">Tanggal akhir harus sama atau setelah tanggal mulai.</p>}

      {bookings.state.status === 'loading' && <p className="field__hint" aria-busy="true">Memuat pesanan...</p>}
      {bookings.state.status === 'error' && (
        <Banner tone="danger" title="Pesanan Belum Bisa Dimuat" action={<Button onClick={bookings.reload}>Coba Lagi</Button>}>Coba lagi sebentar lagi.</Banner>
      )}
      {bookings.state.status === 'ready' && (bookings.state.data.items.length === 0 ? (
        <section className="panel"><p className="field__hint">Belum ada pesanan pada rentang ini.</p></section>
      ) : (
        <section className="panel" aria-labelledby="results-title">
          <h2 id="results-title" className="panel__title">Daftar Pesanan</h2>
          <div className="booking-table-wrap">
            <SortSelect columns={COLUMNS} sort={sort} onSort={onSort} />
            <table className="booking-table booking-table--driver">
              <thead>
                <tr>
                  <th scope="col" className="col-no">No</th>
                  {COLUMNS.map((column) => <SortTh key={column.key} column={column} sort={sort} onSort={onSort} className={COLUMN_CLASS[column.key]} />)}
                </tr>
              </thead>
              <tbody>
                {bookings.state.data.items.map((booking, index) => {
                  const row = bookingRow(booking)
                  return (
                    <tr key={row.key}>
                      <td data-label="No" className="col-no">{(page - 1) * 10 + index + 1}</td>
                      <td data-label="Tanggal">{formatShortDate(row.date)} {row.date.slice(0, 4)}</td>
                      <td data-label="Jam" className="booking-table__time"><Truncate text={row.time} /></td>
                      <td data-label="Pemesan"><Truncate text={booking.requester_name} /></td>
                      <td data-label="Divisi" className="col-phone"><Truncate text={booking.division} /></td>
                      <td data-label="Kategori Tujuan"><Truncate text={booking.category_name || '-'} /></td>
                      <td data-label="Tujuan"><Truncate text={booking.destination} /></td>
                      <td data-label="Catatan" className="col-phone"><Truncate text={booking.notes?.trim() || '-'} /></td>
                      <td data-label="Status"><StatusBadge kind={booking.status} label={HISTORY_STATUS_LABEL[booking.status]} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pagination page={bookings.state.data.page} pageSize={bookings.state.data.page_size} total={bookings.state.data.total} itemsOnPage={bookings.state.data.items.length} noun="pesanan" label="Halaman pesanan" onPage={setPage} />
        </section>
      ))}
    </main>
  )
}
