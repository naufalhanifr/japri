import type { PublicBooking } from '../api/types'
import { bookingTimeLabel } from '../lib/format'

// Urutan isi booking di kartu dan dialog rincian: Pemesan, Divisi, Jam, Tujuan, Catatan (ARD bagian 16, butir 12).
// Catatan kosong ditulis "-".
export function bookingFacts(booking: PublicBooking, hours?: string): { key: string; label: string; value: string }[] {
  return [
    { key: 'requester', label: 'Pemesan', value: booking.requester_name },
    { key: 'division', label: 'Divisi', value: booking.division },
    { key: 'hours', label: 'Jam', value: hours ?? bookingTimeLabel(booking) },
    { key: 'destination', label: 'Tujuan', value: booking.destination },
    { key: 'notes', label: 'Catatan', value: booking.notes?.trim() ? booking.notes : '-' },
  ]
}
