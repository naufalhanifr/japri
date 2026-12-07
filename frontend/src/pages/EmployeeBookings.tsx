import { useMemo, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { employeeBookingApi, employeeRequest } from '../api/employee'
import type { Category } from '../api/admin'
import type { AdminBooking, AdminBookingsPage, EmployeeProfile, PublicBooking } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { BookingActionDialogs, type PendingAction } from '../components/BookingActionDialogs'
import { BookingDetailDialog } from '../components/BookingDetailDialog'
import { BookingForm, type BookingDriver, type SelfRequester } from '../components/BookingForm'
import { Banner } from '../components/Banner'
import { IconButton } from '../components/IconButton'
import { Button } from '../components/Button'
import { DateField, Field, SelectField } from '../components/Fields'
import { Pagination } from '../components/Pagination'
import { StatusBadge } from '../components/StatusBadge'
import { useToast } from '../components/Toast'
import { useDashboard } from '../hooks/useDashboard'
import { useResource } from '../hooks/useResource'
import { usePageTitle } from '../hooks/usePageTitle'
import { bookingActions, bookingTimeRange } from '../lib/bookings'
import { todayWib, wibParts, formatClock, formatShortDate } from '../lib/date'
import { defaultWindow, HISTORY_STATUS_LABEL, HISTORY_STATUS_OPTIONS } from '../lib/historyQuery'

interface EmployeeDriver { id: number; name: string; phone: string; vehicle_type: string; vehicle_plate: string; linked: boolean }

// Halaman pegawai hanya untuk pegawai yang sudah mengganti sandi sementara.
export function EmployeeBookings({ history = false }: { history?: boolean }) {
  const { state } = useAuth()
  if (state.status === 'loading') return <main id="main" className="page" aria-busy="true" />
  if (state.status !== 'employee') return <Navigate to="/login" replace />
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
  const dashboard = useDashboard()
  const requester = useMemo(() => requesterOf(employee), [employee])
  const [detail, setDetail] = useState<PublicBooking | null>(null)

  const trips = useMemo(() => {
    if (dashboard.state.status !== 'ready') return null
    const all: PublicBooking[] = dashboard.state.data.drivers.flatMap((card) => card.trips ?? [])
    // Semua pesanan hari ini sudah ada di dashboard (tidak per halaman), jadi urutan terakhir di atas cukup di sini (PRD 18 T6)
    return all.sort((a, b) => b.start_at.localeCompare(a.start_at))
  }, [dashboard.state])

  const loadError = drivers.state.status === 'error' || divisions.state.status === 'error'
  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__titles">
        <h1 className="page__title">Pesan Driver</h1>
        <p className="page__lead page__lead--wide">Buat pesanan atas nama Anda. Pesanan dikirim ke driver lewat Telegram dan menunggu konfirmasi.</p>
      </div>
      <div className="booking-layout">
        {loadError ? (
          <Banner tone="danger" title="Form Belum Bisa Dimuat" action={<Button onClick={() => { drivers.reload(); divisions.reload() }}>Coba Lagi</Button>}>
            Daftar driver atau divisi belum bisa dimuat.
          </Banner>
        ) : drivers.state.status === 'ready' && divisions.state.status === 'ready' ? (
          <BookingForm
            drivers={bookingDrivers(drivers.state.data.items)}
            divisions={divisions.state.data.items}
            today={today}
            api={employeeBookingApi}
            requester={requester}
            onSaved={({ booking }) => {
              toast(`Pesanan dikirim ke ${booking.driver.name}. Menunggu konfirmasi driver.`)
              dashboard.retry()
            }}
          />
        ) : (
          <p className="field__hint" aria-busy="true">Memuat form...</p>
        )}
        <section className="panel" aria-labelledby="jadwal-hari-ini">
          <h2 className="panel__title" id="jadwal-hari-ini">Jadwal Hari Ini</h2>
          {trips === null ? (
            dashboard.state.status === 'error'
              ? <Banner tone="danger" title="Jadwal Belum Bisa Dimuat" action={<Button onClick={dashboard.retry}>Coba Lagi</Button>}>Coba lagi sebentar lagi.</Banner>
              : <p className="field__hint" aria-busy="true">Memuat jadwal...</p>
          ) : trips.length === 0 ? (
            <p className="field__hint">Belum ada pesanan hari ini.</p>
          ) : (
            <>
              <p className="field__hint">{trips.length} pesanan · jam paling akhir di atas</p>
              <div className="booking-table-wrap">
                <table className="booking-table">
                  <thead><tr><th scope="col" className="col-no">No</th><th scope="col">Jam</th><th scope="col">Driver</th><th scope="col">Pemesan</th><th scope="col">Status</th><th scope="col" className="col-aksi">Aksi</th></tr></thead>
                  <tbody>
                    {trips.map((trip, index) => (
                      <tr key={trip.id}>
                        <td data-label="No" className="col-no">{index + 1}</td>
                        <td data-label="Jam" className="booking-table__time">
                          {formatClock(trip.start_at)} - {trip.end_at ? formatClock(trip.end_at) : 'Selesai'}
                        </td>
                        <td data-label="Driver">{trip.driver.name}</td>
                        <td data-label="Pemesan">{trip.requester_name}</td>
                        <td data-label="Status"><StatusBadge kind={trip.overdue && trip.status === 'berjalan' ? 'overdue' : trip.status} /></td>
                        <td data-label="Aksi" className="col-aksi">
                          <IconButton icon="eye" label={`Detail pesanan ${trip.driver.name} ${formatClock(trip.start_at)}`} onClick={() => setDetail(trip)} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      </div>
      {detail && (
        <BookingDetailDialog booking={detail} chatHref={`/api/employee/drivers/${detail.driver.id}/chat`} onClose={() => setDetail(null)} />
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
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [detail, setDetail] = useState<AdminBooking | null>(null)
  const toast = useToast()
  const { drivers, divisions } = useFormData()
  const categories = useResource('employee-history-categories', async (signal) => (await employeeRequest<{ items: Category[] }>('/destination-options/category', { signal })).items)
  const requester = useMemo(() => requesterOf(employee), [employee])
  const rangeBad = window.from > window.to

  const bookings = useResource(`employee-bookings:${window.from}:${window.to}:${status}:${page}`, async (signal) => {
    if (rangeBad) return { items: [], page: 1, page_size: 10, total: 0 } satisfies AdminBookingsPage
    if (!status) return employeeRequest<AdminBookingsPage>('/bookings', { signal, params: { page: String(page), page_size: '10', from: window.from, to: window.to } })
    // Server belum menyaring status: ambil semua halaman lalu saring di sini.
    const all: AdminBooking[] = []
    for (let cursor = 1; ; cursor += 1) {
      const result = await employeeRequest<AdminBookingsPage>('/bookings', { signal, params: { page: String(cursor), page_size: '100', from: window.from, to: window.to } })
      all.push(...result.items)
      if (result.items.length === 0 || all.length >= result.total) break
    }
    const filtered = all.filter((item) => item.status === status)
    return { items: filtered.slice((page - 1) * 10, page * 10), page, page_size: 10, total: filtered.length }
  })

  const categoryName = (id?: number | null) => (categories.state.status === 'ready' ? categories.state.data.find((c) => c.id === id)?.name : undefined)
  const change = (next: { from?: string; to?: string; status?: string }) => {
    setWindow((w) => ({ from: next.from ?? w.from, to: next.to ?? w.to }))
    if (next.status !== undefined) setStatus(next.status)
    setPage(1)
  }
  const driverItems = drivers.state.status === 'ready' ? drivers.state.data.items : []

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__titles">
        <h1 className="page__title">Pesanan</h1>
        <p className="page__lead page__lead--wide">Hanya pesanan milik Anda.</p>
      </div>
      <section className="panel" aria-label="Filter riwayat">
        <div className="filters">
          <Field label="Dari" htmlFor="riwayat-dari">
            <DateField id="riwayat-dari" labelId="riwayat-dari-label" value={window.from} today={today} onChange={(from) => change({ from })} />
          </Field>
          <Field label="Sampai" htmlFor="riwayat-sampai">
            <DateField id="riwayat-sampai" labelId="riwayat-sampai-label" value={window.to} today={today} onChange={(to) => change({ to })} />
          </Field>
          <Field label="Status" htmlFor="riwayat-status">
            <SelectField id="riwayat-status" labelId="riwayat-status-label" value={status} options={HISTORY_STATUS_OPTIONS} placeholder="Semua" onChange={(value) => change({ status: value })} />
          </Field>
        </div>
        {rangeBad && <p className="field__error" role="alert">Tanggal akhir harus sama atau setelah tanggal mulai.</p>}
      </section>

      {bookings.state.status === 'loading' && <p className="field__hint" aria-busy="true">Memuat riwayat...</p>}
      {bookings.state.status === 'error' && (
        <Banner tone="danger" title="Riwayat Belum Bisa Dimuat" action={<Button onClick={bookings.reload}>Coba Lagi</Button>}>Coba lagi sebentar lagi.</Banner>
      )}
      {bookings.state.status === 'ready' && (bookings.state.data.items.length === 0 ? (
        <section className="panel"><p className="field__hint">Belum ada pesanan pada rentang ini.</p></section>
      ) : (
        <section className="panel">
          <div className="booking-table-wrap">
            <table className="booking-table">
              <thead>
                <tr>
                  <th scope="col" className="col-no">No</th><th scope="col">Tanggal</th><th scope="col">Jam</th><th scope="col">Driver</th><th scope="col">Kategori Tujuan</th><th scope="col" className="col-grow">Tujuan</th><th scope="col">Status</th><th scope="col" className="col-aksi">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {bookings.state.data.items.map((booking, index) => {
                  const actions = bookingActions(booking).filter((a) => a !== 'complete')
                  const date = wibParts(booking.start_at).date
                  const category = categoryName(booking.category_id)
                  return (
                    <tr key={booking.id}>
                      <td data-label="No" className="col-no">{index + 1}</td>
                      <td data-label="Tanggal">{formatShortDate(date)} {date.slice(0, 4)}</td>
                      <td data-label="Jam" className="booking-table__time">{bookingTimeRange(booking)}</td>
                      <td data-label="Driver">{booking.driver.name}</td>
                      <td data-label="Kategori Tujuan">{category ?? '-'}</td>
                      <td data-label="Tujuan" className="col-grow">{booking.destination}</td>
                      <td data-label="Status"><StatusBadge kind={booking.status} label={HISTORY_STATUS_LABEL[booking.status]} /></td>
                      <td data-label="Aksi" className="col-aksi">
                        <IconButton icon="eye" label={`Detail pesanan ${booking.driver.name} ${bookingTimeRange(booking)}`} onClick={() => setDetail(booking)} />
                        {actions.map((action) => (
<IconButton key={action} icon={action === 'edit' ? 'edit' : 'close'} tone={action === 'cancel' ? 'danger' : 'default'} label={`${action === 'edit' ? 'Ubah' : 'Batalkan'} pesanan ${booking.driver.name}`} onClick={() => setPending({ action, booking })} />
                        ))}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <Pagination page={bookings.state.data.page} pageSize={bookings.state.data.page_size} total={bookings.state.data.total} itemsOnPage={bookings.state.data.items.length} noun="pesanan" label="Halaman pesanan" onPage={setPage} />
          {detail && (
            <BookingDetailDialog booking={detail} chatHref={`/api/employee/drivers/${detail.driver.id}/chat`} actions={bookingActions(detail).filter((a) => a !== 'complete')}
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
