import type { PublicBooking } from '../api/types'
import { bookingTimeLabel } from '../lib/format'

export interface Fact {
  key: string
  label: string
  value: string
}

// Urutan isi booking di kartu: Pemesan, Divisi, Jam, Tujuan, Catatan (ARD bagian 16, butir 12).
// Detail Driver memakai Pemesan sebagai judul perjalanan, jadi `withRequester` false (ARD bagian 17, E4).
// Catatan kosong ditulis "-".
export function bookingFacts(booking: Pick<PublicBooking, 'requester_name' | 'division' | 'destination' | 'category_name' | 'notes' | 'start_at' | 'end_at'> & { status?: string; completed_at?: string | null }, { hours, withRequester = true }: { hours?: string; withRequester?: boolean } = {}): Fact[] {
  const facts: Fact[] = [
    { key: 'requester', label: 'Pemesan', value: booking.requester_name },
    { key: 'division', label: 'Divisi', value: booking.division },
    { key: 'hours', label: 'Jam', value: hours ?? bookingTimeLabel(booking) },
    ...(booking.category_name ? [{ key: 'category', label: 'Kategori Tujuan', value: booking.category_name }] : []),
    { key: 'destination', label: 'Tujuan', value: booking.destination },
    { key: 'notes', label: 'Catatan', value: booking.notes?.trim() ? booking.notes : '-' },
  ]
  return withRequester ? facts : facts.filter((fact) => fact.key !== 'requester')
}

// Label abu-abu, nilai hitam, keduanya tidak tebal.
export function FactText({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span className="fact__label">{label}</span> {children}
    </>
  )
}
