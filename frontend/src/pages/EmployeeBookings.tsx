import { useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { employeeBookingApi, employeeRequest } from '../api/employee'
import type { Category } from '../api/admin'
import type { AdminBooking, AdminBookingsPage, EmployeeProfile } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { WrongRole } from '../auth/LoginRedirect'
import { BookingActionDialogs, type PendingAction } from '../components/BookingActionDialogs'
import { BookingDetailDialog } from '../components/BookingDetailDialog'
import { BookingForm, NoActiveDriver, type BookingDriver, type SelfRequester } from '../components/BookingForm'
import { Banner } from '../components/Banner'
import type { IconName } from '../components/Icon'
import { IconButton } from '../components/IconButton'
import { Button } from '../components/Button'
import { DateField, Field, SelectField } from '../components/Fields'
import { FilterCard } from '../components/FilterCard'
import { Truncate } from '../components/Truncate'
import { Pagination } from '../components/Pagination'
import { StatusBadge } from '../components/StatusBadge'
import { useToast } from '../components/Toast'
import { useRowFocus } from '../hooks/useRowFocus'
import { useResource } from '../hooks/useResource'
import { usePageTitle } from '../hooks/usePageTitle'
import { ACTION_LABELS, bookingActions, type BookingAction, bookingRow, listWithStatus, savedToast } from '../lib/bookings'
import { todayWib, formatShortDate } from '../lib/date'
import { defaultWindow, HISTORY_STATUS_LABEL, HISTORY_STATUS_OPTIONS } from '../lib/historyQuery'
import type { SortState } from '../lib/sort'
import { SortSelect, SortTh } from '../components/Sort'

const COLUMNS = [
  { key: 'date', label: 'Tanggal' },
  { key: 'time', label: 'Jam' },
  { key: 'driver', label: 'Driver' },
  { key: 'category', label: 'Kategori Tujuan' },
  { key: 'destination', label: 'Tujuan' },
  { key: 'status', label: 'Status' },
]
const COLUMN_CLASS: Record<string, string> = { date: 'col-date', time: 'col-time', status: 'col-status' }

interface EmployeeDriver { id: number; name: string; phone: string; vehicle_type: string; vehicle_plate: string; linked: boolean }

// Halaman pegawai hanya untuk pegawai yang sudah mengganti sandi sementara.
const ACTION_ICONS: Record<BookingAction, IconName> = { edit: 'edit', cancel: 'close', complete: 'check' }

export function EmployeeBookings({ history = false }: { history?: boolean }) {
  const { state } = useAuth()
  if (state.status === 'loading') return <main id="main" className="page" aria-busy="true" />
  if (state.status !== 'employee') return <WrongRole state={state} />
  if (state.employee.must_change_password) return <Navigate to="/ganti-sandi" replace />
  return history ? <EmployeeHistory employee={state.employee} /> : <EmployeeBooking employee={state.employee} />
}

const requesterOf = (employee: EmployeeProfile): SelfRequester => ({
  id: employee.id, name: employee.display_name, npp: employee.npp, division_id: employee.division_id,
})

// Driver yang belum terhubung Telegram tampil tetapi tidak bisa dipilih (server menolak 422 driver_not_linked).
const bookingDrivers = (items: EmployeeDriver[]): BookingDriver[] =>
  items.map((d) => ({ id: d.id, name: d.name, vehicle_type: d.vehicle_type, linked: d.linked }))

function useFormData() {
  const drivers = useResource('employee-drivers', (signal) => employeeRequest<{ items: EmployeeDriver[] }>('/drivers', { signal }))
  const divisions = useResource('employee-divisions', (signal) => employeeRequest<{ items: { id: number; name: string }[] }>('/divisions', { signal }))
  return { drivers, divisions, ready: drivers.state.status === 'ready' && divisions.state.status === 'ready' }
}

function EmployeeBooking({ employee }: { employee: EmployeeProfile }) {
  usePageTitle('Pesan Driver')
  const toast = useToast()
  const today = useMemo(() => todayWib(), [])
  const { drivers, divisions } = useFormData()
  const requester = useMemo(() => requesterOf(employee), [employee])

  const loadError = drivers.state.status === 'error' || divisions.state.status === 'error'
  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__titles">
        <h1 className="page__title">Pesan Driver</h1>
        <p className="page__lead page__lead--wide">Buat pesanan atas nama Anda. Pesanan dikirim ke driver lewat Telegram dan menunggu konfirmasi.</p>
      </div>
      {loadError ? (
        <Banner tone="danger" title="Form Belum Bisa Dimuat" action={<Button onClick={() => { drivers.reload(); divisions.reload() }}>Coba Lagi</Button>}>
          Daftar driver atau divisi belum bisa dimuat.
        </Banner>
      ) : drivers.state.status === 'ready' && drivers.state.data.items.length === 0 ? (
        // Server hanya mengirim driver aktif (termasuk Cuti dan belum tertaut), jadi daftar kosong berarti tidak ada driver aktif.
        <NoActiveDriver employee />
      ) : drivers.state.status === 'ready' && divisions.state.status === 'ready' ? (
        <BookingForm
          drivers={bookingDrivers(drivers.state.data.items)}
          divisions={divisions.state.data.items}
          today={today}
          api={employeeBookingApi}
          requester={requester}
          onSaved={({ booking }, count) => toast(savedToast(booking.driver.name, count))}
        />
      ) : (
        <p className="field__hint" aria-busy="true">Memuat form...</p>
      )}
    </main>
  )
}

function EmployeeHistory({ employee }: { employee: EmployeeProfile }) {
  usePageTitle('Pesanan')
  const today = useMemo(() => todayWib(), [])
  const [window, setWindow] = useState(() => defaultWindow(today))
  const [status, setStatus] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<SortState>({ key: 'date', order: 'desc' })
  const onSort = (next: SortState) => { setSort(next); setPage(1) }
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [detail, setDetail] = useState<AdminBooking | null>(null)
  const toast = useToast()
  const { drivers, divisions } = useFormData()
  const categories = useResource('employee-history-categories', async (signal) => (await employeeRequest<{ items: Category[] }>('/destination-options/category', { signal })).items)
  const requester = useMemo(() => requesterOf(employee), [employee])
  const rangeBad = window.from > window.to

  const bookings = useResource(`employee-bookings:${window.from}:${window.to}:${status}:${page}:${sort.key}:${sort.order}`, async (signal) => {
    if (rangeBad) return { items: [], page: 1, page_size: 10, total: 0 } satisfies AdminBookingsPage
    return listWithStatus((cursor, size) => employeeRequest<AdminBookingsPage>('/bookings', { signal, params: { page: String(cursor), page_size: String(size), from: window.from, to: window.to, sort: sort.key, order: sort.order } }), status, page)
  })
  const rowFocus = useRowFocus(bookings.state.status === 'ready' ? bookings.state.data : null)

  const categoryName = (id?: number | null) => (categories.state.status === 'ready' ? categories.state.data.find((c) => c.id === id)?.name : undefined)
  const change = (next: { from?: string; to?: string; status?: string }) => {
    setWindow((w) => ({ from: next.from ?? w.from, to: next.to ?? w.to }))
    if (next.status !== undefined) setStatus(next.status)
    setPage(1)
  }
  const driverItems = drivers.state.status === 'ready' ? drivers.state.data.items : []

  return (
    <main id="main" className="page" tabIndex={-1} {...rowFocus}>
      <div className="page__titles">
        <h1 className="page__title">Pesanan</h1>
        <p className="page__lead page__lead--wide">Hanya pesanan milik Anda.</p>
      </div>
      <FilterCard label="Filter riwayat">
          <Field label="Dari" htmlFor="riwayat-dari">
            <DateField id="riwayat-dari" labelId="riwayat-dari-label" value={window.from} today={today} onChange={(from) => change({ from })} />
          </Field>
          <Field label="Sampai" htmlFor="riwayat-sampai">
            <DateField id="riwayat-sampai" labelId="riwayat-sampai-label" value={window.to} today={today} onChange={(to) => change({ to })} />
          </Field>
          <Field label="Status" htmlFor="riwayat-status">
            <SelectField id="riwayat-status" labelId="riwayat-status-label" value={status} options={HISTORY_STATUS_OPTIONS} placeholder="Semua" onChange={(value) => change({ status: value })} />
          </Field>
      </FilterCard>
      {rangeBad && <p className="field__error" role="alert">Tanggal akhir harus sama atau setelah tanggal mulai.</p>}

      {bookings.state.status === 'loading' && <p className="field__hint" aria-busy="true">Memuat riwayat...</p>}
      {bookings.state.status === 'error' && (
        <Banner tone="danger" title="Riwayat Belum Bisa Dimuat" action={<Button onClick={bookings.reload}>Coba Lagi</Button>}>Coba lagi sebentar lagi.</Banner>
      )}
      {bookings.state.status === 'ready' && (bookings.state.data.items.length === 0 ? (
        <section className="panel" aria-labelledby="results-title">
          <h2 id="results-title" className="panel__title">Daftar Pesanan</h2>
          <p className="field__hint">Belum ada pesanan pada rentang ini.</p>
        </section>
      ) : (
        <section className="panel" aria-labelledby="results-title">
          <h2 id="results-title" className="panel__title">Daftar Pesanan</h2>
          <div className="booking-table-wrap">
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
                {bookings.state.data.items.map((booking, index) => {
                  const actions = bookingActions(booking)
                  const row = bookingRow(booking)
                  const category = categoryName(booking.category_id)
                  return (
                    <tr key={row.key} data-row-key={row.key}>
                      <td data-label="No" className="col-no">{index + 1}</td>
                      <td data-label="Tanggal">{formatShortDate(row.date)} {row.date.slice(0, 4)}</td>
                      <td data-label="Jam" className="booking-table__time"><Truncate text={row.time} /></td>
                      <td data-label="Driver"><Truncate text={booking.driver.name} /></td>
                      <td data-label="Kategori Tujuan"><Truncate text={booking.category_name || category || '-'} /></td>
                      <td data-label="Tujuan"><Truncate text={booking.destination} /></td>
                      <td data-label="Status"><StatusBadge kind={booking.status} label={HISTORY_STATUS_LABEL[booking.status]} /></td>
                      <td data-label="Aksi" className="col-aksi">
                        <span className="booking-table__actions">
                          <IconButton icon="eye" label={`Detail pesanan ${booking.driver.name} ${row.label}`} onClick={() => setDetail(booking)} />
                          {actions.map((action) => (
                          <IconButton key={action} icon={ACTION_ICONS[action]} tone={action === 'cancel' ? 'danger' : 'default'} label={`${ACTION_LABELS[action]} pesanan ${booking.driver.name}`} onClick={() => setPending({ action, booking })} />
                          ))}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pagination page={bookings.state.data.page} pageSize={bookings.state.data.page_size} total={bookings.state.data.total} itemsOnPage={bookings.state.data.items.length} noun="pesanan" label="Halaman pesanan" onPage={setPage} />
          {detail && (
            <BookingDetailDialog booking={detail} chatHref={`/api/employee/drivers/${detail.driver.id}/chat`} actions={bookingActions(detail)}
              onAction={(action) => { setDetail(null); setPending({ action, booking: detail }) }} onClose={() => setDetail(null)} />
          )}
        </section>
      ))}

      {divisions.state.status === 'ready' && (
        <BookingActionDialogs
          pending={pending}
          drivers={bookingDrivers(driverItems)}
          divisions={divisions.state.data.items}
          today={today}
          api={employeeBookingApi}
          requester={requester}
          onClose={() => setPending(null)}
          onChanged={() => { bookings.reload(); if (pending?.action === 'cancel') toast('Pesanan dibatalkan') }}
        />
      )}
    </main>
  )
}
