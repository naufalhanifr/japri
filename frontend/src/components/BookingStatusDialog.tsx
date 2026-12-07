import { useState } from 'react'
import { adminBookingApi, type BookingApi } from '../api/admin'
import { ApiError } from '../api/client'
import type { AdminBooking } from '../api/types'
import { bookingTimeRange } from '../lib/bookings'
import { Banner } from './Banner'
import { ConfirmDialog } from './ConfirmDialog'

const FAILED = 'Belum berhasil. Status pesanan tidak berubah. Coba lagi.'

// 409 dari server: status booking sudah berubah di tempat lain (E5). Daftar dimuat ulang oleh pemanggil.
function conflictMessage(code: string | null): string | null {
  if (code === 'booking_completed') return 'Pesanan sudah Selesai dan tidak bisa dibatalkan. Daftar jadwal sudah dimuat ulang.'
  if (code === 'booking_not_active') return 'Pesanan ini sudah tidak aktif, misalnya sudah Dibatalkan atau Selesai. Daftar jadwal sudah dimuat ulang.'
  if (code === 'booking_not_started') return 'Pesanan belum berjalan, jadi belum bisa ditandai selesai. Daftar jadwal sudah dimuat ulang.'
  return null
}

// S7: konfirmasi Batalkan dan Tandai selesai.
export function BookingStatusDialog({
  action,
  booking,
  api = adminBookingApi,
  onDone,
  onConflict,
  onClose,
}: {
  action: 'cancel' | 'complete'
  booking: AdminBooking
  api?: BookingApi
  onDone: () => void
  onConflict: () => void
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [conflict, setConflict] = useState<string | null>(null)
  const cancel = action === 'cancel'
  const title = cancel ? 'Batalkan Pesanan?' : 'Tandai Selesai?'

  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      await api.status(booking.id, action)
      onDone()
    } catch (caught) {
      const message = caught instanceof ApiError && caught.status === 409 ? conflictMessage(caught.code) : null
      if (message) {
        setConflict(message)
        onConflict()
      } else {
        setError(FAILED)
      }
    } finally {
      setBusy(false)
    }
  }

  if (conflict) {
    return (
      <ConfirmDialog title={title} cancelLabel="Tutup" busy={false} error={null} onCancel={onClose}>
        <p>{conflict}</p>
      </ConfirmDialog>
    )
  }

  return (
    <ConfirmDialog
      title={title}
      confirmLabel={cancel ? 'Batalkan Pesanan' : 'Tandai Selesai'}
      busyLabel={cancel ? 'Membatalkan...' : 'Memproses...'}
      cancelLabel={cancel ? 'Jangan Batalkan' : 'Batal'}
      tone={cancel ? 'danger' : 'primary'}
      busy={busy}
      error={error}
      onConfirm={confirm}
      onCancel={onClose}
    >
      <p>{cancel ? 'Batalkan pesanan ini? Driver akan menerima pesan pembatalan.' : 'Pesanan Selesai tidak bisa dibatalkan atau dibuka kembali.'}</p>
      <div className="booking-summary">
        <p className="booking-summary__title">{bookingTimeRange(booking)} · {booking.destination}</p>
        <p className="field__hint">{booking.driver.name} · Pemesan {booking.requester_name} ({booking.division})</p>
      </div>
      {cancel && booking.status === 'menunggu_konfirmasi' && (
        <Banner tone="warning" title="Masih menunggu konfirmasi">
          Pesanan ini masih Menunggu konfirmasi driver. Pembatalan tetap mengirim pesan pembatalan ke driver.
        </Banner>
      )}
      {cancel && booking.status === 'berjalan' && (
        <Banner tone="warning" title="Pesanan sedang berjalan">
          Pesanan ini sedang berjalan. Driver akan menerima pesan pembatalan sekarang.
        </Banner>
      )}
      {!cancel && <p>Driver menerima pesan bahwa pesanan ditandai selesai oleh admin.</p>}
    </ConfirmDialog>
  )
}
