import { useMemo, useState } from 'react'
import { adminBookingApi, fetchAdminBookings, fetchAdminDrivers, fetchDivisions } from '../api/admin'
import { AdminBookingTable } from '../components/AdminBookingTable'
import { BookingDetailDialog } from '../components/BookingDetailDialog'
import { BookingActionDialogs, bookable, type PendingAction } from '../components/BookingActionDialogs'
import { BookingForm, NoActiveDriver } from '../components/BookingForm'
import { Button } from '../components/Button'
import { Pagination } from '../components/Pagination'
import { useToast } from '../components/Toast'
import { PAGE_SIZE } from '../config'
import { usePageTitle } from '../hooks/usePageTitle'
import { useCategoryNames } from '../hooks/useCategoryNames'
import { useResource } from '../hooks/useResource'
import { todayWib } from '../lib/date'
import { bookingActions } from '../lib/bookings'
import type { AdminBooking } from '../api/types'

export function AdminBookings() {
  usePageTitle('Pesan Driver')
  const today = useMemo(() => todayWib(), [])
  const [page, setPage] = useState(1)
  const schedule = useResource(`bookings:${page}`, async (signal) => ({
    result: await fetchAdminBookings({ page, pageSize: PAGE_SIZE, order: 'desc' }, signal),
    now: Date.now(),
  }))
  const drivers = useResource('drivers', fetchAdminDrivers)
  const divisions = useResource('divisions', fetchDivisions)
  const toast = useToast()
  const [pending, setPending] = useState<PendingAction | null>(null)
  const [detail, setDetail] = useState<AdminBooking | null>(null)
  const driverList = drivers.state.status === 'ready' ? drivers.state.data.items : null
  const divisionList = divisions.state.status === 'ready' ? divisions.state.data.items : null
  const categoryNames = useCategoryNames(divisionList)
  const refresh = () => {
    schedule.reload()
    drivers.reload()
  }

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__titles">
        <h1 className="page__title">Pesan Driver</h1>
        <p className="page__lead page__lead--wide">Buat pesanan untuk driver. Pesanan dikirim ke driver lewat Telegram dan menunggu konfirmasi.</p>
      </div>

      <div className="booking-layout">
        {driverList && divisionList &&
          (bookable(driverList).length === 0 ? (
            <NoActiveDriver />
          ) : (
            <BookingForm
              drivers={bookable(driverList)}
              divisions={divisionList}
              today={today}
              api={adminBookingApi}
              onSaved={({ booking }) => {
                toast(`Pesanan dikirim ke ${booking.driver.name}. Menunggu konfirmasi driver.`)
                setPage(1)
                refresh()
              }}
            />
          ))}

        <div className="booking-layout__main">
          <section className="panel booking-schedule" aria-labelledby="schedule-title">
            <div className="panel__titles">
              <h2 id="schedule-title" className="panel__title">Jadwal Hari Ini</h2>
              {schedule.state.status === 'ready' && (
                <p className="panel__meta">{schedule.state.data.result.total} pesanan · jam paling akhir di atas</p>
              )}
            </div>

            {schedule.state.status === 'loading' && <p className="panel__empty" aria-busy="true">Memuat jadwal...</p>}
            {schedule.state.status === 'error' && (
              <div className="state-panel state-panel--center state-panel--flat" role="alert">
                <h3 className="state-panel__title">Jadwal Belum Bisa Dimuat</h3>
                <p className="state-panel__body">Periksa koneksi, lalu coba lagi.</p>
                <Button variant="primary" onClick={schedule.reload}>Coba Lagi</Button>
              </div>
            )}
            {schedule.state.status === 'ready' && schedule.state.data.result.items.length === 0 && (
              <div className="state-panel state-panel--center state-panel--flat">
                <h3 className="state-panel__title">{page > 1 ? 'Halaman Ini Kosong' : 'Belum Ada Jadwal Hari Ini'}</h3>
                <p className="state-panel__body">
                  {page > 1 ? 'Kembali ke halaman pertama.' : 'Pesanan yang dibuat untuk hari ini akan muncul di sini.'}
                </p>
                {page > 1 && <Button variant="primary" onClick={() => setPage(1)}>Ke Halaman Pertama</Button>}
              </div>
            )}
            {schedule.state.status === 'ready' && schedule.state.data.result.items.length > 0 && (
              <>
                <AdminBookingTable
                  bookings={schedule.state.data.result.items}
                  categories={categoryNames}
                  onAction={(action, booking) => setPending({ action, booking })}
                  onDetail={setDetail}
                />
                <Pagination
                  page={schedule.state.data.result.page}
                  pageSize={schedule.state.data.result.page_size}
                  total={schedule.state.data.result.total}
                  itemsOnPage={schedule.state.data.result.items.length}
                  noun="pesanan"
                  label="Halaman jadwal hari ini"
                  onPage={setPage}
                />
              </>
            )}
          </section>
        </div>
      </div>

      {detail && (
        <BookingDetailDialog booking={detail} chatHref={`/api/admin/drivers/${detail.driver.id}/chat`} actions={bookingActions(detail)}
          onAction={(action) => { setDetail(null); setPending({ action, booking: detail }) }} onClose={() => setDetail(null)} />
      )}

      {driverList && divisionList && (
        <BookingActionDialogs
          pending={pending}
          drivers={bookable(driverList)}
          divisions={divisionList}
          today={today}
          onClose={() => setPending(null)}
          onChanged={refresh}
        />
      )}
    </main>
  )
}
