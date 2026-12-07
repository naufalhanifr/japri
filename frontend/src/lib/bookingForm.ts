import { formatLongDate } from './date'

export interface BookingFormValues {
  driver_id: string
  requester_name: string
  requester_employee_id: string
  category_id: string
  division_id: string
  schedule_type: 'per_jam' | 'full_day'
  start_date: string
  // Tanggal selesai (R5): sama dengan tanggal mulai untuk booking satu hari. Dipakai Full day, dan Per jam bila jam selesai diisi.
  end_date: string
  start_time: string
  // Boleh kosong: jam selesai belum diketahui (ARD bagian 14, ADR-011).
  end_time: string
  destination: string
  notes: string
}

export type BookingFormErrors = Partial<Record<keyof BookingFormValues, string>>

export const NOTES_MAX = 500

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
const quarterHours = (from: number, to: number) => Array.from({ length: (to - from) / 15 + 1 }, (_, i) => clock(from + i * 15))

// Pilihan jam kelipatan 15 menit (ARD bagian 17, E5): mulai 06:00 sampai 23:45, selesai 06:15 sampai 24:00.
export const START_TIMES = quarterHours(6 * 60, 23 * 60 + 45)
export const END_TIMES = quarterHours(6 * 60 + 15, 24 * 60)

// Server menolak 24:00 (satu hari, jam 00:00-23:59), jadi tengah malam dikirim sebagai 23:59 dan dibaca kembali sebagai 24:00.
// shortcut: booking yang memang selesai 23:59 tampil sebagai 24:00; BE perlu menerima 24:00 untuk menghapus ini.
const MIDNIGHT_SENT = '23:59'
const toServerTime = (time: string) => (time === '24:00' ? MIDNIGHT_SENT : time)
const fromServerTime = (time: string) => (time === MIDNIGHT_SENT ? '24:00' : time)

// Jam yang bukan kelipatan 15 (booking dari Telegram, mis. 15:25) tetap tampil agar tidak hilang saat Ubah.
export function timeChoices(grid: string[], current: string): string[] {
  return current && !grid.includes(current) ? [...grid, current].sort() : grid
}

// Jam kerja Full day menurut tanggal; aturan ada di server (GET work-hours).
export interface WorkHours { date: string; start: string; end: string }

// "07.30–17.00": keterangan jam kerja di form Full day.
export const workHoursLabel = (hours: Pick<WorkHours, 'start' | 'end'>) => `${hours.start.replace(':', '.')}–${hours.end.replace(':', '.')}`

export const emptyBooking = (date: string): BookingFormValues => ({
  driver_id: '',
  requester_name: '',
  requester_employee_id: '',
  category_id: '',
  division_id: '',
  schedule_type: 'per_jam',
  start_date: date,
  end_date: date,
  start_time: '',
  end_time: '',
  destination: '',
  notes: '',
})

const isFullDay = (v: BookingFormValues) => v.schedule_type === 'full_day'

// Teks galat dari S5. `today` dan `nowTime` (HH:MM) WIB: booking tidak boleh mulai sebelum hari ini atau sebelum jam sekarang (422 start_in_past).
export function validateBooking(v: BookingFormValues, today: string, checkPast = true, nowTime = ''): BookingFormErrors {
  const e: BookingFormErrors = {}
  if (!v.driver_id) e.driver_id = 'Pilih driver.'
  if (!v.requester_employee_id) e.requester_employee_id = 'Pilih pegawai pemesan.'
  if (!v.category_id) e.category_id = 'Pilih kategori tujuan.'
  if (!v.division_id) e.division_id = 'Pilih divisi.'
  if (!v.start_date) e.start_date = 'Pilih tanggal.'
  else if (checkPast && v.start_date < today) e.start_date = 'Booking tidak bisa untuk tanggal yang sudah lewat.'
  if (isFullDay(v) || v.end_time) {
    if (!v.end_date) e.end_date = 'Pilih tanggal selesai.'
    else if (v.start_date && v.end_date < v.start_date) e.end_date = 'Tanggal selesai sebelum tanggal mulai.'
  }
  if (!isFullDay(v)) {
    if (!v.start_time) e.start_time = 'Isi jam mulai.'
    else if (checkPast && nowTime && v.start_date === today && v.start_time < nowTime) e.start_time = 'Jam mulai sudah lewat.'
    else if (v.end_time && v.end_date === v.start_date && v.end_time <= v.start_time) e.end_time = 'Jam selesai harus setelah jam mulai.'
  }
  if (!v.destination.trim()) e.destination = 'Lokasi tujuan wajib diisi.'
  if (v.notes.length > NOTES_MAX) e.notes = 'Catatan maksimal 500 karakter.'
  return e
}

// Full day tidak mengirim jam: server memakai jam kerja (R5). Jam selesai kosong mengirim end_date dan end_time
// sama-sama null, karena server menolak salah satunya saja.
export function bookingPayload(v: BookingFormValues) {
  const base = {
    driver_id: Number(v.driver_id),
    requester_name: v.requester_name.trim(),
    requester_employee_id: Number(v.requester_employee_id),
    category_id: Number(v.category_id),
    division_id: Number(v.division_id),
    destination: v.destination.trim(),
    notes: v.notes.trim(),
    schedule_type: v.schedule_type,
    start_date: v.start_date,
  }
  if (isFullDay(v)) return { ...base, end_date: v.end_date }
  return {
    ...base,
    start_time: v.start_time,
    end_date: v.end_time ? v.end_date : null,
    end_time: v.end_time ? toServerTime(v.end_time) : null,
  }
}

// Cukup isian untuk menanyakan bentrok ke server.
export const scheduleComplete = (v: BookingFormValues) =>
  Boolean(v.driver_id && v.start_date && (!isFullDay(v) || v.end_date)) &&
  (isFullDay(v) || (Boolean(v.start_time) && (!v.end_time || v.end_time > v.start_time)))

// Parameter overlap-check dari isian form. Full day dan jam selesai kosong tidak mengirim jam yang bersangkutan.
export function overlapParams(v: BookingFormValues) {
  const p = bookingPayload(v)
  return {
    driver_id: p.driver_id,
    schedule_type: p.schedule_type,
    start_date: p.start_date,
    ...('start_time' in p ? { start_time: p.start_time } : {}),
    ...(p.end_date ? { end_date: p.end_date as string } : {}),
    ...('end_time' in p && p.end_time ? { end_time: p.end_time } : {}),
  }
}

// "Senin, 23 Nov": hari lengkap, bulan tiga huruf, tanpa tahun (S5, S6).
export const shortDay = (date: string) => formatLongDate(date).replace(/ \d{4}$/, '').replace(/(\d+ \w{3})\w*$/, '$1')

// Baris pratinjau pesan konfirmasi ke driver di S5. Mengikuti teks server (backend/app/messages.py).
// "Senin, 23 Nov – Selasa, 24 Nov" untuk booking lintas hari; satu hari tetap satu tanggal.
export const dayRange = (v: Pick<BookingFormValues, 'start_date' | 'end_date'>) =>
  v.end_date && v.end_date !== v.start_date ? `${shortDay(v.start_date)} – ${shortDay(v.end_date)}` : shortDay(v.start_date)

export function previewLines(v: BookingFormValues, divisionName: string, hours?: Pick<WorkHours, 'start' | 'end'>): string[] {
  const day = dayRange(v)
  const when = isFullDay(v)
    ? `${day} · Full day${hours ? ` (${hours.start}–${hours.end})` : ''}`
    : v.end_time
      ? `${day} · ${v.start_time}–${v.end_time}`
      : `${day} · ${v.start_time} sampai selesai`
  const lines = [when, `Pemesan: ${v.requester_name.trim()}${divisionName ? ` (${divisionName})` : ''}`, `Tujuan: ${v.destination.trim()}`]
  if (v.notes.trim()) lines.push(`Catatan: ${v.notes.trim()}`)
  return lines
}

// Ganti tanggal mulai. Tanggal selesai ikut bila tadinya sama dengan tanggal mulai (perjalanan sehari), atau bila tertinggal sebelum tanggal baru.
export const withStartDate = <T extends BookingFormValues>(v: T, start: string): T => ({
  ...v,
  start_date: start,
  end_date: v.end_date === v.start_date || v.end_date < start ? start : v.end_date,
})

export interface BookingSource {
  driver: { id: number }
  requester_name: string
  requester_employee_id?: number | null
  category_id?: number | null
  division_id: number
  destination: string
  notes: string | null
  schedule_type: 'per_jam' | 'full_day'
  start_at: string
  end_at: string | null
}

const datePart = (iso: string) => iso.slice(0, 10)
const timePart = (iso: string) => iso.slice(11, 16)

// Waktu API sudah WIB (+07:00), jadi tanggal dan jam bisa diambil langsung dari teksnya.
export function valuesFromBooking(b: BookingSource): BookingFormValues {
  return {
    driver_id: String(b.driver.id),
    requester_name: b.requester_name,
    requester_employee_id: b.requester_employee_id ? String(b.requester_employee_id) : '',
    category_id: b.category_id ? String(b.category_id) : '',
    division_id: String(b.division_id),
    schedule_type: b.schedule_type,
    start_date: datePart(b.start_at),
    end_date: b.end_at ? datePart(b.end_at) : datePart(b.start_at),
    start_time: timePart(b.start_at),
    end_time: b.end_at ? fromServerTime(timePart(b.end_at)) : '',
    destination: b.destination,
    notes: b.notes ?? '',
  }
}

type Payload = ReturnType<typeof bookingPayload>
type AnyPayload = Partial<Record<string, string | number | null>>

// Field PATCH yang berubah. Field jadwal yang tidak dikirim memakai nilai lama di server.
export function changedBookingFields(values: BookingFormValues, original: BookingFormValues): Partial<Payload> {
  const next = bookingPayload(values) as AnyPayload
  const before = bookingPayload(original) as AnyPayload
  return Object.fromEntries(Object.keys(next).filter((k) => next[k] !== before[k]).map((k) => [k, next[k]])) as Partial<Payload>
}

// Sama dengan FIELD_LABELS di backend/app/messages.py, untuk baris "Berubah:" di pratinjau T3.
const CHANGE_LABELS: Record<string, string> = {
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
  return [...new Set(Object.keys(changes).map((k) => CHANGE_LABELS[k]).filter((l): l is string => Boolean(l)))]
}
