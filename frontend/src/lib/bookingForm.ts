import { addDays, formatLongDate } from './date'

// Jam satu hari dalam pesanan lintas hari per jam (PRD 17 S4). Jam kosong sampai diisi.
export interface DaySlot { date: string; start_time: string; end_time: string }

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
  // Wajib dipilih (PRD 20 V4): jam, atau OPEN_END bila belum diketahui.
  end_time: string
  // Hanya dipakai bila pesanan per jam lintas hari (lihat isMultiDay). Tanggal tanpa isian memakai jam atas.
  day_slots: DaySlot[]
  destination: string
  notes: string
}

export type BookingFormErrors = Partial<Record<keyof BookingFormValues, string>>

export const NOTES_MAX = 500

const pad = (n: number) => String(n).padStart(2, '0')
const clock = (minutes: number) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`
const halfHours = (from: number, to: number) => Array.from({ length: (to - from) / 30 + 1 }, (_, i) => clock(from + i * 30))

export const START_TIMES = halfHours(60, 23 * 60 + 30)
export const END_TIMES = halfHours(90, 24 * 60)

// Pilihan "Sampai Selesai"; '' berarti belum dipilih. Server menerimanya sebagai end_time kosong.
export const OPEN_END = 'Sampai Selesai'
const endClock = (time: string) => (time === OPEN_END ? '' : time)

// Jam di luar daftar (diketik, atau pesanan dari Telegram, mis. 15:25) tetap tampil agar tidak hilang saat Ubah.
export function timeChoices(grid: string[], current: string): string[] {
  return current && !grid.includes(current) ? [...grid, current].sort() : grid
}

// Jam yang diketik: "9", "0900", "09.00", atau "09:00" menjadi HH:MM (PRD 18 T2). "" berarti kosong; null berarti tidak valid.
// `open` menerima "Sampai Selesai" (jam selesai); `midnight` menerima 24:00 untuk jam selesai.
export function normalizeTime(raw: string, { open = false, midnight = false } = {}): string | null {
  const text = raw.trim()
  if (!text) return ''
  if (open && text.toLowerCase() === OPEN_END.toLowerCase()) return OPEN_END
  // Bentuk yang dikenali saja: "9", "930", "0900", "9:00", "09.00". "9:5" dan "9.5" ditolak, bukan ditebak.
  const m = text.match(/^(\d{1,2})$|^(\d{1,2})(\d{2})$|^(\d{1,2})[:.](\d{2})$/)
  if (!m) return null
  const hour = Number(m[1] ?? m[2] ?? m[4])
  const minute = Number(m[3] ?? m[5] ?? 0)
  if (minute > 59) return null
  if (hour === 24 && minute === 0 && midnight) return '24:00'
  return hour > 23 ? null : clock(hour * 60 + minute)
}

// Jam mulai paling awal (JAPRI-210 T5): 00:00 tidak ditawarkan dan ditolak saat diketik.
export const EARLIEST_START = START_TIMES[0]
export const START_TOO_EARLY = `Jam mulai paling awal ${EARLIEST_START}.`
// Alasan driver tidak bisa dipilih di dropdown Driver (JAPRI-210 T4); null bila bisa. Belum tertaut didahulukan.
export function driverBlock(linked: boolean, state: string | null | undefined): string | null {
  if (!linked) return 'Belum terhubung'
  return state === 'cuti' ? 'Sedang Cuti' : null
}

// Isi dropdown Kategori yang kosong: kategori bergantung pada divisi pemesan.
export const categoryEmptyText = (hasRequester: boolean) => (hasRequester ? 'Kategori tidak ditemukan.' : 'Pilih pemesan dulu.')

// Pesanan baru dan ubah jadwal hanya menerima menit 00 atau 30 (server: time_step_invalid). Tambah Perjalanan lampau bebas.
export const TIME_STEP_ERROR = 'Jam harus kelipatan 30 menit, misalnya 09:00 atau 09:30.'
// Jam ganjil yang sama dengan nilai tersimpan tidak diperiksa, agar pesanan lama tetap bisa disimpan.
function offStep(raw: string, saved?: string): boolean {
  const n = normalizeTime(raw, { open: true, midnight: true })
  if (!n || n === OPEN_END || n.endsWith(':00') || n.endsWith(':30')) return false
  return n !== normalizeTime(saved ?? '', { open: true, midnight: true })
}

// 422 jam dari server (time_step_invalid, start_too_early) menjadi galat di isian jamnya, bukan banner umum.
export function timeFieldError(code: string | null, details: unknown): BookingFormErrors | null {
  const d = Array.isArray(details) ? details[0] as { field?: string; reason?: string } | undefined : undefined
  const field = d?.field?.match(/(start_time|end_time)$/)?.[1]
  const text = d?.reason === 'time_step_invalid' || code === 'time_step_invalid' ? TIME_STEP_ERROR
    : d?.reason === 'start_too_early' || code === 'start_too_early' ? START_TOO_EARLY : null
  if (!text || !(field || code === 'time_step_invalid' || code === 'start_too_early')) return null
  return { [d?.field?.includes('day_slots') ? 'day_slots' : (field ?? 'start_time')]: text }
}

export const INVALID_TIME = 'Jam tidak valid. Pakai format 24 jam, misalnya 09:00.'
export const END_REQUIRED = 'Pilih jam selesai atau Sampai Selesai.'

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
  day_slots: [],
  destination: '',
  notes: '',
})

const isFullDay = (v: BookingFormValues) => v.schedule_type === 'full_day'
// Per jam lintas hari: jam dipilih per tanggal, jam atas tidak dipakai (PRD 17 S4).
export const isMultiDay = (v: BookingFormValues) => v.schedule_type === 'per_jam' && v.end_date > v.start_date

export const datesBetween = (from: string, to: string): string[] => {
  const dates: string[] = []
  for (let d = from; d && to && d <= to; d = addDays(d, 1)) dates.push(d)
  return dates
}

// Satu entri per tanggal dari mulai sampai selesai. Tanggal tanpa isian memakai jam atas sebagai awal.
export const slotsFor = (v: BookingFormValues): DaySlot[] =>
  datesBetween(v.start_date, v.end_date).map((date) =>
    v.day_slots.find((slot) => slot.date === date) ?? { date, start_time: v.start_time, end_time: v.end_time })

const slotsComplete = (v: BookingFormValues) =>
  slotsFor(v).every((slot) => slot.start_time && slot.end_time && (slot.end_time === OPEN_END || slot.end_time > slot.start_time))

// Teks galat dari S5. `today` dan `nowTime` (HH:MM) WIB: booking tidak boleh mulai sebelum hari ini atau sebelum jam sekarang (422 start_in_past).
export function validateBooking(v: BookingFormValues, today: string, checkPast = true, nowTime = '', { original, anyMinute = false }: { original?: BookingFormValues; anyMinute?: boolean } = {}): BookingFormErrors {
  const e: BookingFormErrors = {}
  const saved = original ? slotsFor(original) : []
  const bad = (raw: string, was?: string) => !anyMinute && offStep(raw, was)
  if (!v.driver_id) e.driver_id = 'Pilih driver.'
  if (!v.requester_employee_id) e.requester_employee_id = 'Pilih pegawai pemesan.'
  if (!v.category_id) e.category_id = 'Pilih kategori tujuan.'
  if (!v.division_id) e.division_id = 'Pilih divisi.'
  if (!v.start_date) e.start_date = 'Pilih tanggal.'
  else if (checkPast && v.start_date < today) e.start_date = 'Pesanan tidak bisa untuk tanggal yang sudah lewat.'
  if (isFullDay(v) || v.end_time || isMultiDay(v)) {
    if (!v.end_date) e.end_date = 'Pilih tanggal selesai.'
    else if (v.start_date && v.end_date < v.start_date) e.end_date = 'Tanggal selesai sebelum tanggal mulai.'
  }
  if (isMultiDay(v)) {
    const slots = slotsFor(v)
    if (slots.some((slot) => !slot.start_time)) e.day_slots = 'Isi jam mulai untuk setiap hari.'
    else if (slots.some((slot) => !slot.end_time)) e.day_slots = 'Pilih jam selesai atau Sampai Selesai untuk setiap hari.'
    else if (slots.some((slot) => normalizeTime(slot.start_time) === null || normalizeTime(slot.end_time, { open: true, midnight: true }) === null)) e.day_slots = INVALID_TIME
    else if (slots.some((slot) => (normalizeTime(slot.start_time) ?? '') < EARLIEST_START)) e.day_slots = START_TOO_EARLY
    else if (slots.some((slot) => bad(slot.start_time, saved.find((o) => o.date === slot.date)?.start_time) || bad(slot.end_time, saved.find((o) => o.date === slot.date)?.end_time))) e.day_slots = TIME_STEP_ERROR
    else if (slots.some((slot) => endClock(slot.end_time) && slot.end_time <= slot.start_time)) e.day_slots = 'Jam selesai harus setelah jam mulai di setiap hari.'
    else if (checkPast && nowTime && v.start_date === today && slots[0].start_time < nowTime) e.day_slots = 'Jam mulai sudah lewat.'
  } else if (!isFullDay(v)) {
    if (!v.start_time) e.start_time = 'Isi jam mulai.'
    else if (normalizeTime(v.start_time) === null) e.start_time = INVALID_TIME
    else if ((normalizeTime(v.start_time) ?? '') < EARLIEST_START) e.start_time = START_TOO_EARLY
    else if (bad(v.start_time, original?.start_time)) e.start_time = TIME_STEP_ERROR
    else if (checkPast && nowTime && v.start_date === today && v.start_time < nowTime) e.start_time = 'Jam mulai sudah lewat.'
    if (!v.end_time) e.end_time = END_REQUIRED
    else if (normalizeTime(v.end_time, { open: true, midnight: true }) === null) e.end_time = INVALID_TIME
    else if (bad(v.end_time, original?.end_time)) e.end_time = TIME_STEP_ERROR
    else if (!e.start_time && endClock(v.end_time) && v.end_date === v.start_date && v.end_time <= v.start_time) e.end_time = 'Jam selesai harus setelah jam mulai.'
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
  if (isMultiDay(v)) {
    return {
      ...base,
      start_time: null,
      end_time: null,
      end_date: v.end_date,
      day_slots: slotsFor(v).map((slot) => ({ date: slot.date, start_time: slot.start_time, end_time: endClock(slot.end_time) || null })),
    }
  }
  return {
    ...base,
    start_time: v.start_time,
    end_date: endClock(v.end_time) ? v.end_date : null,
    end_time: endClock(v.end_time) || null,
  }
}

// Cukup isian untuk menanyakan bentrok ke server.
export const scheduleComplete = (v: BookingFormValues) => {
  if (isMultiDay(v)) return Boolean(v.driver_id && v.start_date && slotsComplete(v))
  return Boolean(v.driver_id && v.start_date && (!isFullDay(v) || v.end_date)) &&
    (isFullDay(v) || (Boolean(v.start_time) && normalizeTime(v.start_time) !== null && Boolean(v.end_time) && (v.end_time === OPEN_END || v.end_time > v.start_time)))
}

// Parameter overlap-check dari isian form. Full day dan jam selesai kosong tidak mengirim jam yang bersangkutan.
export function overlapParams(v: BookingFormValues) {
  const p = bookingPayload(v)
  return {
    driver_id: p.driver_id,
    schedule_type: p.schedule_type,
    start_date: p.start_date,
    ...('start_time' in p && p.start_time ? { start_time: p.start_time } : {}),
    ...(p.end_date ? { end_date: p.end_date as string } : {}),
    ...('end_time' in p && p.end_time ? { end_time: p.end_time } : {}),
  }
}

// "Senin, 23 Nov": hari lengkap, bulan tiga huruf, tanpa tahun (S5, S6).
export const shortDay = (date: string) => formatLongDate(date).replace(/ \d{4}$/, '').replace(/(\d+ \w{3})\w*$/, '$1')

// "Senin, 23 Nov – Selasa, 24 Nov" untuk booking lintas hari; satu hari tetap satu tanggal.
export const dayRange = (v: Pick<BookingFormValues, 'start_date' | 'end_date'>) =>
  v.end_date && v.end_date !== v.start_date ? `${shortDay(v.start_date)} – ${shortDay(v.end_date)}` : shortDay(v.start_date)

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des']
const ASK_OKE = 'Balas /oke untuk menerima jadwal ini, atau /tolak dan alasannya untuk menolak.'

export interface PreviewNames { driver: string; division: string; category: string }

// Jam seperti di pesan bot: "09:00 - 10:00", "09:00 - selesai", Full Day memakai jam kerja.
function hoursText(v: BookingFormValues, hours?: Pick<WorkHours, 'start' | 'end'>): string {
  if (isFullDay(v)) return hours ? `${hours.start} - ${hours.end}` : 'jam kerja'
  return `${v.start_time} - ${endClock(v.end_time) || 'selesai'}`
}

function slotText(v: BookingFormValues, hours?: Pick<WorkHours, 'start' | 'end'>): string {
  const [y1, m1, d1] = v.start_date.split('-').map(Number)
  const first = `${d1} ${SHORT_MONTHS[m1 - 1]} ${y1}`
  if (!v.end_date || v.end_date === v.start_date) return `${first} ${hoursText(v, hours)}`
  const [y2, m2, d2] = v.end_date.split('-').map(Number)
  const last = isFullDay(v) && hours ? hours.end : endClock(v.end_time) || 'selesai'
  return `${first} ${isFullDay(v) && hours ? hours.start : v.start_time} - ${d2} ${SHORT_MONTHS[m2 - 1]} ${y2} ${last}`
}

const SCHEDULE_FIELDS = ['schedule_type', 'start_date', 'end_date', 'start_time', 'end_time', 'day_slots']
// Tanggal atau jam berubah (FR-43): pesanan Terjadwal kembali meminta /oke driver.
export const scheduleChanged = (after: BookingFormValues, before: BookingFormValues) =>
  Object.keys(changedBookingFields(after, before)).some((k) => SCHEDULE_FIELDS.includes(k))

// Baris "Berubah:" seperti change_lines di backend/app/messages.py.
function changeLines(before: BookingFormValues, after: BookingFormValues, was: PreviewNames, now: PreviewNames, hours?: Pick<WorkHours, 'start' | 'end'>): string[] {
  const pairs: [string, string, string][] = []
  if (before.requester_name.trim() !== after.requester_name.trim()) pairs.push(['Pemesan', before.requester_name.trim(), after.requester_name.trim()])
  if (before.division_id !== after.division_id) pairs.push(['Divisi', was.division, now.division])
  if (before.destination.trim() !== after.destination.trim()) pairs.push(['Tujuan', before.destination.trim(), after.destination.trim()])
  if (before.category_id !== after.category_id) pairs.push(['Kategori', was.category, now.category])
  if (scheduleChanged(after, before)) {
    pairs.push(['Jadwal', slotText(before, hours), slotText(after, hours)])
  }
  if (before.notes.trim() !== after.notes.trim()) pairs.push(['Catatan', before.notes.trim() || '-', after.notes.trim() || '-'])
  return pairs.map(([label, old, next]) => `Berubah: ${label} dari ${old} jadi ${next}`)
}

export interface PreviewInput {
  title: string
  asks: boolean
  v: BookingFormValues
  now: PreviewNames
  creator: { name: string; role: 'admin' | 'pegawai' }
  hours?: Pick<WorkHours, 'start' | 'end'>
  // Perubahan terhadap nilai awal, hanya untuk pratinjau Ubah.
  before?: { v: BookingFormValues; names: PreviewNames }
}

// Pratinjau pesan ke driver. Mengikuti _booking_notice di backend/app/messages.py: judul, garis, isi, Pembuat, ajakan.
export function previewMessage({ title, asks, v, now, creator, hours, before }: PreviewInput): string[] {
  const days = v.end_date && v.end_date !== v.start_date && !(isFullDay(v) && v.end_date === v.start_date)
    ? `${formatLongDate(v.start_date)} sampai ${formatLongDate(v.end_date)}`
    : formatLongDate(v.start_date)
  return [
    title,
    '---',
    `Driver: ${now.driver}`,
    `Hari: ${days}`,
    `Jam: ${hoursText(v, hours)}`,
    `Pemesan: ${v.requester_name.trim()} (${now.division})`,
    `Kategori Tujuan: ${now.category}`,
    `Tujuan: ${v.destination.trim()}`,
    `Catatan: ${v.notes.trim() || '-'}`,
    ...(before ? changeLines(before.v, v, before.names, now, hours) : []),
    '---',
    `Pembuat: ${creator.name} (${creator.role})`,
    ...(asks ? ['', ASK_OKE] : []),
  ]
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
  // Jam per hari dari server (pesanan lintas hari baru). Null untuk pesanan lama dan satu hari.
  day_slots?: { date: string; start: string; end: string }[] | null
}

const datePart = (iso: string) => iso.slice(0, 10)
const timePart = (iso: string) => iso.slice(11, 16)

// Waktu API sudah WIB (+07:00), jadi tanggal dan jam bisa diambil langsung dari teksnya.
export function valuesFromBooking(b: BookingSource): BookingFormValues {
  // 00:00 sebagai waktu selesai adalah 24:00 pada tanggal sebelumnya.
  const midnight = b.end_at !== null && timePart(b.end_at) === '00:00'
  const endDate = b.end_at ? datePart(b.end_at) : datePart(b.start_at)
  return {
    driver_id: String(b.driver.id),
    requester_name: b.requester_name,
    requester_employee_id: b.requester_employee_id ? String(b.requester_employee_id) : '',
    category_id: b.category_id ? String(b.category_id) : '',
    division_id: String(b.division_id),
    schedule_type: b.schedule_type,
    start_date: datePart(b.start_at),
    end_date: midnight ? addDays(endDate, -1) : endDate,
    start_time: timePart(b.start_at),
    end_time: midnight ? '24:00' : b.end_at ? timePart(b.end_at) : OPEN_END,
    day_slots: (b.day_slots ?? []).map((slot) => ({ date: slot.date, start_time: slot.start, end_time: slot.end || OPEN_END })),
    destination: b.destination,
    notes: b.notes ?? '',
  }
}

// Item batch untuk satu tanggal; Sampai Selesai tidak mengirim end_time.
export function batchItem(v: BookingFormValues) {
  const day = { ...v, end_date: v.start_date, day_slots: [] }
  const p = bookingPayload(day)
  return {
    date: v.start_date,
    driver_id: p.driver_id,
    destination: p.destination,
    category_id: p.category_id,
    notes: p.notes,
    schedule_type: p.schedule_type,
    ...('start_time' in p && p.start_time ? { start_time: p.start_time } : {}),
    ...('end_time' in p && p.end_time ? { end_time: p.end_time } : {}),
  }
}

export const MAX_BATCH_DAYS = 31

type Payload = ReturnType<typeof bookingPayload>
type AnyPayload = Partial<Record<string, string | number | null>>

// Field PATCH yang berubah. Field jadwal yang tidak dikirim memakai nilai lama di server.
export function changedBookingFields(values: BookingFormValues, original: BookingFormValues): Partial<Payload> {
  const next = bookingPayload(values) as AnyPayload
  const before = bookingPayload(original) as AnyPayload
  return Object.fromEntries(Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(before[k])).map((k) => [k, next[k]])) as Partial<Payload>
}
