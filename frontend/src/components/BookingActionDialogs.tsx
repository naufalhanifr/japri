import type { AdminBooking, AdminDriver } from '../api/types'
import type { BookingAction } from '../lib/bookings'
import { BookingForm } from './BookingForm'
import { BookingStatusDialog } from './BookingStatusDialog'
import { useToast } from './Toast'

export interface PendingAction {
  action: BookingAction
  booking: AdminBooking
}

// Hanya driver Aktif dan tidak Cuti yang ditawarkan (FR-8); server tetap menolak yang lain.
export const bookable = (drivers: AdminDriver[]) => drivers.filter((d) => d.is_active && !d.is_on_leave)

// Dialog Ubah, Batalkan, dan Tandai selesai yang dipakai Jadwal Hari Ini dan Riwayat Booking.
export function BookingActionDialogs({
  pending,
  drivers,
  divisions,
  today,
  onClose,
  onChanged,
}: {
  pending: PendingAction | null
  drivers: AdminDriver[]
  divisions: { id: number; name: string }[]
  today: string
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
        drivers={bookable(drivers)}
        divisions={divisions}
        today={today}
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
