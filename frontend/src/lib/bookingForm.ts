import { formatLongDate, parseClock } from './date'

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
const TIME_FORMAT = 'Tulis jam dengan format 24 jam, contoh 13:00.'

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
  else if (parseClock(v.start_time) !== v.start_time) e.start_time = TIME_FORMAT
  if (!v.end_time) e.end_time = 'Isi jam selesai.'
  else if (parseClock(v.end_time) !== v.end_time) e.end_time = TIME_FORMAT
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
  Boolean(v.driver_id && v.start_date && endDate(v) && parseClock(v.start_time) === v.start_time && parseClock(v.end_time) === v.end_time) &&
  (v.start_date !== endDate(v) || v.end_time > v.start_time)

// "Senin, 23 Nov": hari lengkap, bulan tiga huruf, tanpa tahun (S5, S6).
export const shortDay = (date: string) => formatLongDate(date).replace(/ \d{4}$/, '').replace(/(\d+ \w{3})\w*$/, '$1')

// Baris pratinjau pesan Telegram "Jadwal baru" di S5. Hari dan tanggal tanpa tahun, seperti layar.
export function previewLines(v: BookingFormValues, divisionName: string): string[] {
  const end = endDate(v)
  const when =
    v.start_date === end
      ? `${shortDay(v.start_date)} · ${v.start_time}-${v.end_time}`
      : `${shortDay(v.start_date)} ${v.start_time} - ${shortDay(end)} ${v.end_time}`
  const lines = [v.schedule_type === 'full_day' ? `Full day · ${when}` : when]
  lines.push(`Pemesan: ${v.requester_name.trim()}${divisionName ? ` (${divisionName})` : ''}`)
  lines.push(`Tujuan: ${v.destination.trim()}`)
  if (v.notes.trim()) lines.push(`Catatan: ${v.notes.trim()}`)
  return lines
}

export interface BookingSource {
  driver: { id: number }
  requester_name: string
  division_id: number
  destination: string
  notes: string | null
  schedule_type: 'per_jam' | 'full_day'
  start_at: string
  end_at: string
}

const datePart = (iso: string) => iso.slice(0, 10)
const timePart = (iso: string) => iso.slice(11, 16)

// Waktu API sudah WIB (+07:00), jadi tanggal dan jam bisa diambil langsung dari teksnya.
export function valuesFromBooking(b: BookingSource): BookingFormValues {
  return {
    driver_id: String(b.driver.id),
    requester_name: b.requester_name,
    division_id: String(b.division_id),
    schedule_type: b.schedule_type,
    multi_day: datePart(b.start_at) !== datePart(b.end_at),
    start_date: datePart(b.start_at),
    end_date: datePart(b.end_at),
    start_time: timePart(b.start_at),
    end_time: timePart(b.end_at),
    destination: b.destination,
    notes: b.notes ?? '',
  }
}

type Payload = ReturnType<typeof bookingPayload>

// Field PATCH yang berubah. Field jadwal yang tidak dikirim memakai nilai lama di server.
export function changedBookingFields(values: BookingFormValues, original: BookingFormValues): Partial<Payload> {
  const next = bookingPayload(values)
  const before = bookingPayload(original)
  return Object.fromEntries(
    (Object.keys(next) as (keyof Payload)[]).filter((k) => next[k] !== before[k]).map((k) => [k, next[k]]),
  ) as Partial<Payload>
}

// Sama dengan FIELD_LABELS di backend/app/messages.py, untuk baris "Berubah:" di pratinjau T3.
const CHANGE_LABELS: Partial<Record<keyof Payload, string>> = {
  requester_name: 'Pemesan',
  division_id: 'Divisi',
  destination: 'Tujuan',
  notes: 'Catatan',
  schedule_type: 'Jenis jadwal',
  start_date: 'Jadwal',
  end_date: 'Jadwal',
  start_time: 'Jadwal',
  end_time: 'Jadwal',
}

export function changeLabels(changes: Partial<Payload>): string[] {
  return [...new Set((Object.keys(changes) as (keyof Payload)[]).map((k) => CHANGE_LABELS[k]).filter((l): l is string => Boolean(l)))]
}
