import { adminBookingApi, type BookingApi } from '../api/admin'
import type { AdminBooking, AdminDriver } from '../api/types'
import type { BookingAction } from '../lib/bookings'
import { BookingForm, type BookingDriver, type SelfRequester } from './BookingForm'
import { BookingStatusDialog } from './BookingStatusDialog'
import { useToast } from './Toast'

export interface PendingAction {
  action: BookingAction
  booking: AdminBooking
}

// Hanya driver Aktif dan tidak Cuti yang ditawarkan (FR-8); server tetap menolak yang lain.
export const bookable = (drivers: AdminDriver[]): BookingDriver[] =>
  drivers.filter((d) => d.is_active && !d.is_on_leave).map((d) => ({ id: d.id, name: d.name, vehicle_type: d.vehicle_type, linked: d.telegram.linked }))

// Dialog Ubah, Batalkan, dan Tandai selesai yang dipakai Jadwal Hari Ini dan Riwayat Booking.
export function BookingActionDialogs({
  pending,
  drivers,
  divisions,
  today,
  api = adminBookingApi,
  requester,
  onClose,
  onChanged,
}: {
  pending: PendingAction | null
  drivers: BookingDriver[]
  divisions: { id: number; name: string }[]
  today: string
  api?: BookingApi
  requester?: SelfRequester
  onClose: () => void
  onChanged: () => void
}) {
  const toast = useToast()
  if (!pending) return null
  if (pending.action === 'edit') {
    return (
      <BookingForm
        key={pending.booking.id}
        booking={pending.booking}
        drivers={drivers}
        divisions={divisions}
        today={today}
        api={api}
        requester={requester}
        onSaved={() => {
          onClose()
          toast('Perubahan tersimpan')
          onChanged()
        }}
        onCancel={onClose}
        onConflict={onChanged}
      />
    )
  }
  return (
    <BookingStatusDialog
      key={`${pending.action}-${pending.booking.id}`}
      action={pending.action}
      api={api}
      booking={pending.booking}
      onDone={() => {
        onClose()
        onChanged()
      }}
      onConflict={onChanged}
      onClose={onClose}
    />
  )
}
