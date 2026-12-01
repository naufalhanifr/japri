import { formatLongDate } from './date'

export interface BookingFormValues {
  driver_id: string
  requester_name: string
  division_id: string
  schedule_type: 'per_jam' | 'full_day'
  multi_day: boolean
  start_date: string
  end_date: string
  start_time: string
  end_time: string
  destination: string
  notes: string
}

export type BookingFormErrors = Partial<Record<keyof BookingFormValues, string>>

export const NOTES_MAX = 500

export const emptyBooking = (date: string): BookingFormValues => ({
  driver_id: '',
  requester_name: '',
  division_id: '',
  schedule_type: 'per_jam',
  multi_day: false,
  start_date: date,
  end_date: date,
  start_time: '',
  end_time: '',
  destination: '',
  notes: '',
})

const endDate = (v: BookingFormValues) => (v.multi_day ? v.end_date : v.start_date)

// Teks galat dari S5. `today` WIB: booking tidak boleh mulai sebelum hari ini (422 booking_in_past).
export function validateBooking(v: BookingFormValues, today: string, checkPast = true): BookingFormErrors {
  const e: BookingFormErrors = {}
  if (!v.driver_id) e.driver_id = 'Pilih driver.'
  if (!v.requester_name.trim()) e.requester_name = 'Nama pemesan wajib diisi.'
  if (!v.division_id) e.division_id = 'Pilih divisi.'
  if (!v.start_date) e.start_date = 'Pilih tanggal.'
  else if (checkPast && v.start_date < today) e.start_date = 'Booking tidak bisa untuk tanggal yang sudah lewat.'
  if (v.multi_day && !v.end_date) e.end_date = 'Pilih tanggal selesai.'
  else if (v.multi_day && v.end_date < v.start_date) e.end_date = 'Tanggal selesai harus sama atau setelah tanggal mulai.'
  if (!v.start_time) e.start_time = 'Isi jam mulai.'
  if (!v.end_time) e.end_time = 'Isi jam selesai.'
  else if (v.start_time && v.start_date === endDate(v) && v.end_time <= v.start_time) {
    e.end_time = 'Jam selesai harus setelah jam mulai.'
  }
  if (!v.destination.trim()) e.destination = 'Tujuan wajib diisi.'
  if (v.notes.length > NOTES_MAX) e.notes = 'Catatan maksimal 500 karakter.'
  return e
}

export function bookingPayload(v: BookingFormValues) {
  return {
    driver_id: Number(v.driver_id),
    requester_name: v.requester_name.trim(),
    division_id: Number(v.division_id),
    destination: v.destination.trim(),
    notes: v.notes.trim(),
    schedule_type: v.schedule_type,
    start_date: v.start_date,
    end_date: endDate(v),
    start_time: v.start_time,
    end_time: v.end_time,
  }
}

// Cukup isian untuk menanyakan bentrok ke server.
export const scheduleComplete = (v: BookingFormValues) =>
  Boolean(v.driver_id && v.start_date && endDate(v) && v.start_time && v.end_time) &&
  (v.start_date !== endDate(v) || v.end_time > v.start_time)

// Baris pratinjau pesan Telegram "Jadwal baru" di S5. Hari dan tanggal tanpa tahun, seperti layar.
export function previewLines(v: BookingFormValues, divisionName: string): string[] {
  const day = (date: string) => formatLongDate(date).replace(/ \d{4}$/, '')
  const short = (date: string) => day(date).replace(/(\d+ \w{3})\w*$/, '$1')
  const end = endDate(v)
  const when =
    v.start_date === end
      ? `${short(v.start_date)} · ${v.start_time}-${v.end_time}`
      : `${short(v.start_date)} ${v.start_time} - ${short(end)} ${v.end_time}`
  const lines = [v.schedule_type === 'full_day' ? `Full day · ${when}` : when]
  lines.push(`Pemesan: ${v.requester_name.trim()}${divisionName ? ` (${divisionName})` : ''}`)
  lines.push(`Tujuan: ${v.destination.trim()}`)
  if (v.notes.trim()) lines.push(`Catatan: ${v.notes.trim()}`)
  return lines
}
