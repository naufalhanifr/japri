import { useMemo } from 'react'
import { adminBookingApi, fetchAdminDrivers, fetchDivisions } from '../api/admin'
import { bookable } from '../components/BookingActionDialogs'
import { Banner } from '../components/Banner'
import { BookingForm, NoActiveDriver } from '../components/BookingForm'
import { Button } from '../components/Button'
import { useToast } from '../components/Toast'
import { usePageTitle } from '../hooks/usePageTitle'
import { useResource } from '../hooks/useResource'
import { savedToast } from '../lib/bookings'
import { todayWib } from '../lib/date'

export function AdminBookings() {
  usePageTitle('Pesan Driver')
  const today = useMemo(() => todayWib(), [])
  const drivers = useResource('drivers', fetchAdminDrivers)
  const divisions = useResource('divisions', fetchDivisions)
  const toast = useToast()
  const driverList = drivers.state.status === 'ready' ? drivers.state.data.items : null
  const divisionList = divisions.state.status === 'ready' ? divisions.state.data.items : null

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__titles">
        <h1 className="page__title">Pesan Driver</h1>
        <p className="page__lead page__lead--wide">Buat pesanan untuk driver. Pesanan dikirim ke driver lewat Telegram dan menunggu konfirmasi.</p>
      </div>

      {(drivers.state.status === 'error' || divisions.state.status === 'error') && (
        <Banner tone="danger" title="Form Belum Bisa Dimuat" action={<Button onClick={() => { drivers.reload(); divisions.reload() }}>Coba Lagi</Button>}>
          Daftar driver atau divisi belum bisa dimuat.
        </Banner>
      )}
      {driverList && divisionList &&
        (bookable(driverList).length === 0 ? (
          <NoActiveDriver />
        ) : (
          <BookingForm
            drivers={bookable(driverList)}
            divisions={divisionList}
            today={today}
            api={adminBookingApi}
            onSaved={({ booking }, count) => {
              toast(savedToast(booking.driver.name, count))
              drivers.reload()
            }}
          />
        ))}
    </main>
  )
}
