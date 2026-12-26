import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { fetchEmployees, type BookingApi, type BookingSaved, type Category } from '../api/admin'
import { fetchDashboard } from '../api/public'
import { sessionRequest } from '../api/session'
import { ApiError, isAbortError } from '../api/client'
import type { AdminBooking, EmployeeAccount } from '../api/types'
import { isIsoDate } from '../lib/date'
import { overlapLine } from '../lib/bookings'
import {
  batchItem,
  bookingPayload,
  changedBookingFields,
  datesBetween,
  emptyBooking,
  END_TIMES,
  NOTES_MAX,
  isMultiDay,
  MAX_BATCH_DAYS,
  overlapParams,
  previewMessage,
  scheduleChanged as scheduleEdited,
  scheduleComplete,
  shortDay,
  slotsFor,
  START_TIMES,
  categoryEmptyText,
  driverBlock,
  timeChoices,
  timeFieldError,
  validateBooking,
  withStartDate,
  valuesFromBooking,
  workHoursLabel,
  type BookingFormErrors,
  type WorkHours,
  type BookingFormValues,
} from '../lib/bookingForm'
import { Banner } from './Banner'
import { DaySlotFields } from './DaySlotFields'
import { TimeField } from './TimeField'
import { ComboField, DateField, Field, FieldError, SelectField, type SelectOption } from './Fields'
import { Button } from './Button'
import { ConfirmDialog } from './ConfirmDialog'
import { Icon } from './Icon'
import { Popup } from './Popup'
import { useAuth } from '../auth/AuthContext'
import { useResource } from '../hooks/useResource'
import { formatClock, formatLongDate } from '../lib/date'

const FIELD_ORDER: (keyof BookingFormValues)[] = [
  'requester_employee_id', 'division_id', 'start_date', 'end_date', 'driver_id', 'start_time', 'end_time', 'category_id', 'destination', 'notes',
]

// Isian yang berbeda tiap tanggal. Tanggal pertama memakai `values`; tanggal berikutnya menyimpan isiannya sendiri.
type DayValues = Pick<BookingFormValues, 'schedule_type' | 'driver_id' | 'category_id' | 'destination' | 'start_time' | 'end_time'>
const EMPTY_DAY: DayValues = { schedule_type: 'per_jam', driver_id: '', category_id: '', destination: '', start_time: '', end_time: '' }
const DAY_FIELDS = Object.keys(EMPTY_DAY)

// Galat 422 server yang punya tempat di isian. Selain ini tampil sebagai banner gagal simpan.
function serverFieldError(code: string | null): BookingFormErrors | null {
  if (code === 'booking_in_past') return { start_date: 'Pesanan tidak bisa untuk tanggal yang sudah lewat.' }
  if (code === 'start_in_past') return { start_date: 'Waktu mulai sudah lewat. Pilih tanggal atau jam yang akan datang.' }
  if (code === 'driver_start_too_early') return { start_time: 'Jam mulai lebih awal dari jam tersedia driver.' }
  if (code === 'driver_on_leave') return { driver_id: 'Driver sedang Cuti. Pilih driver lain.' }
  if (code === 'driver_inactive' || code === 'driver_not_found') return { driver_id: 'Driver tidak aktif. Pilih driver lain.' }
  if (code === 'driver_not_linked') return { driver_id: 'Driver belum terhubung ke Telegram. Pilih driver lain.' }
  if (code === 'division_invalid') return { division_id: 'Pilih divisi.' }
  if (code === 'employee_invalid') return { requester_employee_id: 'Pilih pegawai aktif.' }
  if (code === 'weekly_category_limit') return { category_id: 'Driver sudah punya pesanan kategori ini di hari lain pada minggu kerja yang sama.' }
  if (code === 'full_day_closed') return { start_date: 'Jam kerja hari ini sudah habis, Full Day tidak bisa dipesan.' }
  if (code === 'destination_option_invalid') return { category_id: 'Kategori tidak tersedia untuk divisi ini.' }
  return null
}

// Isi pop up penolakan kategori mingguan (PRD 19.1); null bila galat lain.
function weeklyRejection(error: unknown): { driver: string; category: string; date: string } | null {
  if (!(error instanceof ApiError) || error.code !== 'weekly_category_limit' || !Array.isArray(error.details)) return null
  const detail = error.details[0] as { driver_name?: string; category_name?: string; date?: string } | undefined
  return detail?.driver_name && detail.date ? { driver: detail.driver_name, category: detail.category_name ?? '-', date: detail.date } : null
}

export interface BookingDriver {
  id: number
  name: string
  vehicle_type: string
  // Sudah terhubung ke Telegram; yang belum tampil tetapi tidak bisa dipilih.
  linked: boolean
}

// Pegawai yang membuat pesanan atas namanya sendiri: pemesan dan divisi tidak bisa diganti.
export interface SelfRequester {
  id: number
  name: string
  npp: string
  division_id: number
}

// S5 Booking baru, atau S6 Ubah booking di dalam dialog bila `booking` diisi.
// `drivers` sudah tersaring: hanya Aktif dan tidak Cuti. Yang belum terhubung Telegram tampil tetapi tidak bisa dipilih.
export function BookingForm({
  drivers,
  divisions,
  today,
  booking,
  api,
  requester,
  onSaved,
  onCancel,
  onConflict,
}: {
  drivers: BookingDriver[]
  divisions: { id: number; name: string }[]
  today: string
  api: BookingApi
  requester?: SelfRequester
  booking?: AdminBooking
  // `count`: jumlah pesanan yang tersimpan (lebih dari satu untuk beberapa tanggal).
  onSaved: (saved: BookingSaved, count?: number) => void
  onCancel?: () => void
  // Booking dibatalkan di tempat lain (409): jadwal perlu dimuat ulang agar status Dibatalkan terlihat.
  onConflict?: () => void
}) {
  const idBase = useId()
  const id = (field: keyof BookingFormValues) => `${idBase}-${field}`
  const [original] = useState(() => (booking ? valuesFromBooking(booking) : null))
  const selfValues = (): Partial<BookingFormValues> => requester
    ? { requester_employee_id: String(requester.id), requester_name: requester.name, division_id: String(requester.division_id) }
    : {}
  const [values, setValues] = useState(() => original ?? { ...emptyBooking(today), ...selfValues() })
  const [errors, setErrors] = useState<BookingFormErrors>({})
  const [extra, setExtra] = useState<Record<string, Partial<DayValues>>>({})
  const [dayErrors, setDayErrors] = useState<BookingFormErrors[]>([])
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [cancelledElsewhere, setCancelledElsewhere] = useState(false)
  const [overlap, setOverlap] = useState<{ key: string; bookings: AdminBooking[] } | null>(null)
  // 409 booking_overlap saat simpan (admin lain lebih dulu menyimpan jadwal yang sama).
  const [saveConflict, setSaveConflict] = useState<{ key: string; message: string; bookings: AdminBooking[] } | null>(null)
  const employees = useResource(requester ? 'booking-employees:self' : 'booking-employees', requester ? () => Promise.resolve({ items: [] as EmployeeAccount[] }) : fetchEmployees)
  const [options, setOptions] = useState<{ division: string; categories: Category[] } | null>(null)
  const [optionError, setOptionError] = useState(false)
  const [optionsAttempt, setOptionsAttempt] = useState(0)

  useEffect(() => {
    if (!values.division_id) return
    const controller = new AbortController()
    const division = values.division_id
    api.categories(division, controller.signal).then(
      (categories) => { setOptions({ division, categories }); setOptionError(false) },
      (error) => { if (!isAbortError(error)) setOptionError(true) },
    )
    return () => controller.abort()
  }, [values.division_id, optionsAttempt, api])

  const [hours, setHours] = useState<WorkHours | null>(null)
  const fullDayDate = values.schedule_type === 'full_day' && isIsoDate(values.start_date) ? values.start_date : null
  useEffect(() => {
    if (!fullDayDate) return
    const controller = new AbortController()
    api.workHours(fullDayDate, controller.signal).then(setHours, (error) => {
      if (!isAbortError(error)) setHours(null)
    })
    return () => controller.abort()
  }, [fullDayDate, api])
  const workHours = hours && hours.date === fullDayDate ? hours : undefined

  // Full Day untuk hari ini ditutup setelah jam kerja habis (PRD 19 U11); server juga menolak.
  const [todayHours, setTodayHours] = useState<WorkHours | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    api.workHours(today, controller.signal).then(setTodayHours, () => {})
    return () => controller.abort()
  }, [today, api])
  const fullDayClosed = values.start_date === today && original?.schedule_type !== 'full_day' &&
    todayHours !== null && formatClock(new Date().toISOString()) >= todayHours.end
  if (fullDayClosed && values.schedule_type === 'full_day') setValues((c) => ({ ...c, schedule_type: 'per_jam' }))

  // Penolakan server yang pesannya siap tampil (FR-43).
  const [rejected, setRejected] = useState<string | null>(null)
  const [weekly, setWeekly] = useState<ReturnType<typeof weeklyRejection>>(null)
  // U21: nama driver pada penolakan jadwal bentrok.
  const [clash, setClash] = useState<string | null>(null)
  // U18: driver yang sedang jalan dipesan atau diubah untuk hari ini, menunggu jawaban "Sudah" atau "Belum".
  const [askRunning, setAskRunning] = useState(false)

  // U19: semua driver yang bisa dipesan sedang jalan.
  const live = useResource(booking ? 'booking-live:edit' : 'booking-live', (signal) => (booking ? Promise.resolve(null) : fetchDashboard(signal)))
  const stateOf = new Map((live.state.status === 'ready' ? live.state.data?.drivers ?? [] : []).map((card) => [card.driver.id, card.state]))
  const usable = drivers.filter((d) => d.linked && stateOf.get(d.id) !== 'cuti')
  const allRunning = usable.length > 0 && usable.every((d) => stateOf.get(d.id) === 'sedang_jalan')
  const [grabClosed, setGrabClosed] = useState(false)
  const grabPath = api.grabContactPath
  const grab = useResource(allRunning && grabPath ? `grab:${grabPath}` : 'grab:off', (signal) =>
    allRunning && grabPath ? sessionRequest<{ configured: boolean; display_name: string | null }>(grabPath, { signal }) : Promise.resolve(null))
  const grabInfo = grab.state.status === 'ready' ? grab.state.data : null

  // Status dibaca ulang saat kirim. Gagal membaca tidak menghalangi: server tetap menolak jadwal bentrok.
  const needsRunningConfirm = async (targets: BookingFormValues[]) => {
    // Pesanan lintas hari lama dihitung hari ini bila rentangnya mencakup hari ini.
    // Pesanan yang sedang diubah dan sudah Berjalan sendiri yang membuat driver Sedang Jalan: tidak perlu konfirmasi.
    const ownRunning = booking?.status === 'berjalan' ? booking.driver.id : null
    const todays = targets.filter((day) => day.start_date === today || (day.start_date < today && day.end_date >= today)).map((day) => Number(day.driver_id)).filter((id) => id !== ownRunning)
    if (todays.length === 0) return false
    try {
      const data = await fetchDashboard(new AbortController().signal)
      return data.drivers.some((card) => card.state === 'sedang_jalan' && todays.includes(card.driver.id))
    } catch {
      return false
    }
  }

  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const createCategory = async (name: string, apply: (id: string) => void) => {
    if (!api.createCategory || creating) return
    setCreating(true)
    setCreateError(null)
    try {
      const created = await api.createCategory(name, values.division_id)
      setOptions((current) => (current && !current.categories.some((c) => c.id === created.id)
        ? { ...current, categories: [...current.categories, created] }
        : current))
      apply(String(created.id))
    } catch (error) {
      setCreateError(error instanceof ApiError && error.code === 'destination_option_exists'
        ? 'Nama kategori sudah dipakai di divisi ini.'
        : 'Kategori belum bisa ditambahkan. Coba lagi.')
    } finally {
      setCreating(false)
    }
  }

  const currentOptions = options?.division === values.division_id ? options : null
  const division = divisions.find((d) => String(d.id) === values.division_id)
  const payload = bookingPayload(values)
  // Pengecekan bentrok belum mengenal jam per hari (overlap-check memakai satu rentang), jadi lintas hari tidak diperiksa di depan.
  // Sampai Selesai memblokir sampai 24:00 (PRD 19 U11), jadi ikut diperiksa. Beberapa tanggal diperiksa server saat simpan.
  const overlapQuery = scheduleComplete(values) && !isMultiDay(values) && (booking || values.end_date === values.start_date)
    ? { ...overlapParams(values), exclude_booking_id: booking?.id }
    : null
  const overlapKey = overlapQuery ? JSON.stringify(overlapQuery) : null
  const conflictKey = JSON.stringify(payload)

  useEffect(() => {
    if (!overlapKey || !api.overlap) return
    const controller = new AbortController()
    // Jeda singkat agar mengetik jam tidak memicu satu permintaan per tombol.
    const timer = setTimeout(() => {
      api.overlap!(JSON.parse(overlapKey), controller.signal).then(
        (result) => setOverlap({ key: overlapKey, bookings: result.bookings }),
        (error) => {
          // Peringatan bentrok hanya bantuan; gagal memeriksa tidak menghalangi simpan.
          if (!isAbortError(error)) setOverlap(null)
        },
      )
    }, 300)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [overlapKey, api])

  const overlaps = overlap && overlap.key === overlapKey ? overlap.bookings : []
  // PATCH hanya memeriksa bentrok bila driver atau jadwal berubah (03 API bagian 6).
  const scheduleChanged =
    !original ||
    (['driver_id', 'start_date', 'end_date', 'start_time', 'end_time', 'schedule_type', 'day_slots'] as const).some((k) => JSON.stringify(values[k]) !== JSON.stringify(original[k]))
  const conflictOnSave = saveConflict && saveConflict.key === conflictKey ? saveConflict : null
  const blocked = scheduleChanged && overlaps.length > 0 && !conflictOnSave
  // Setelah 409 bentrok, mencoba lagi pasti gagal: simpan nonaktif sampai driver atau jadwal diganti (keputusan PO).
  const saveDisabled = conflictOnSave !== null
  const driverName = (value: string) => drivers.find((d) => String(d.id) === value)?.name ?? booking?.driver.name ?? '-'
  // Booking lama yang tanggalnya sudah lewat tetap bisa diubah tanpa mengganti tanggal (sama dengan server).
  const pastAllowed = original !== null && original.start_date < today
  const set = <K extends keyof BookingFormValues>(field: K, value: BookingFormValues[K]) => {
    // Galat dan aria-invalid hilang begitu isian diubah, tanpa menunggu kirim ulang.
    setErrors((current) => (current[field] ? { ...current, [field]: undefined } : current))
    setValues((current) => ({ ...current, [field]: value }))
  }

  // Pesanan lintas hari lama masih diubah sebagai satu pesanan; pesanan baru dipecah satu per tanggal (PRD 19 U6).
  const legacyMulti = original !== null && original.end_date > original.start_date
  const dates = !booking && values.end_date > values.start_date ? datesBetween(values.start_date, values.end_date) : null
  const days: BookingFormValues[] = dates
    ? dates.slice(0, MAX_BATCH_DAYS).map((date, i) => ({ ...values, ...(i === 0 ? {} : { ...EMPTY_DAY, ...extra[date] }), start_date: date, end_date: date, day_slots: [] }))
    : [values]
  const dayId = (index: number, field: keyof BookingFormValues) => (index === 0 ? id(field) : `${idBase}-d${index}-${field}`)
  const setDay = <K extends keyof DayValues>(index: number, date: string, field: K, value: DayValues[K]) => {
    if (index === 0) set(field, value as BookingFormValues[K])
    else setExtra((c) => ({ ...c, [date]: { ...c[date], [field]: value } }))
  }

  const focusFirst = (found: BookingFormErrors, index = 0) => {
    const first = FIELD_ORDER.find((field) => found[field])
    if (first) document.getElementById(dayId(index, first))?.focus()
  }

  const reset = () => {
    // Tanggal tetap untuk pesanan berikutnya (S5 Sukses menyimpan).
    setValues({ ...emptyBooking(values.start_date), ...selfValues(), driver_id: values.driver_id })
    setExtra({})
    setErrors({})
    setDayErrors([])
  }

  // Beberapa tanggal: semua tersimpan atau tidak sama sekali. Galat server menunjuk items.<n>.<field>.
  const submitBatch = async (confirmed: boolean) => {
    const now = formatClock(new Date().toISOString())
    const found = days.map((day) => validateBooking(day, today, true, now))
    const tooLong = dates!.length > MAX_BATCH_DAYS
    const shared: BookingFormErrors = { ...(found[0].requester_employee_id ? { requester_employee_id: found[0].requester_employee_id } : {}), ...(found[0].division_id ? { division_id: found[0].division_id } : {}), ...(found[0].notes ? { notes: found[0].notes } : {}), ...(tooLong ? { end_date: `Maksimal ${MAX_BATCH_DAYS} tanggal sekali kirim.` } : {}) }
    setErrors(shared)
    setDayErrors(found)
    const bad = found.findIndex((e) => Object.keys(e).length > 0)
    if (tooLong) return focusFirst(shared)
    if (bad >= 0) return focusFirst(found[bad], bad)
    setSaving(true)
    setFailed(false)
    if (!confirmed && await needsRunningConfirm(days)) {
      setSaving(false)
      return setAskRunning(true)
    }
    try {
      const saved = await api.createBatch(Number(values.requester_employee_id), days.map(batchItem))
      reset()
      onSaved(saved.items[0], saved.items.length)
    } catch (error) {
      setWeekly(weeklyRejection(error))
      const detail = error instanceof ApiError && Array.isArray(error.details) ? (error.details as { field?: string }[])[0] : undefined
      const at = detail?.field?.match(/^items\.(\d+)(?:\.(\w+))?$/)
      if (!(error instanceof ApiError) || !at) {
        setFailed(true)
      } else {
        const index = Number(at[1])
        if (error.code === 'booking_overlap') setClash(driverName(days[index]?.driver_id ?? ''))
        const named = at[2] && DAY_FIELDS.includes(at[2]) && !(days[index]?.schedule_type === 'full_day' && at[2].endsWith('_time')) ? at[2] as keyof DayValues : null
        const mapped = serverFieldError(error.code)
        const fieldError: BookingFormErrors = mapped && Object.keys(mapped).some((k) => DAY_FIELDS.includes(k))
          ? mapped
          : { [named ?? 'start_date']: mapped ? Object.values(mapped)[0] : error.message }
        setDayErrors(days.map((_, i) => (i === index ? fieldError : {})))
        focusFirst(fieldError, index)
      }
    } finally {
      setSaving(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!saving) void send(false)
  }

  const send = async (confirmed: boolean) => {
    if (dates) return submitBatch(confirmed)
    // Saat mengubah, tanggal lampau hanya ditolak bila tanggal mulai diganti (sama dengan server).
    const found = validateBooking(values, today, !original || values.start_date !== original.start_date || values.start_time !== original.start_time, formatClock(new Date().toISOString()), { original: original ?? undefined })
    setErrors(found)
    if (Object.keys(found).length > 0) return focusFirst(found)
    if (saveDisabled) return
    if (blocked) return setClash(driverName(values.driver_id))
    setSaving(true)
    setFailed(false)
    try {
      if (booking && original) {
        const changes = changedBookingFields(values, original)
        if (Object.keys(changes).length === 0) return onCancel?.()
        if (!confirmed && await needsRunningConfirm([values])) return setAskRunning(true)
        return onSaved(await api.update(booking.id, changes))
      }
      if (!confirmed && await needsRunningConfirm([values])) return setAskRunning(true)
      const saved = await api.create(payload)
      reset()
      onSaved(saved)
    } catch (error) {
      const fieldError = error instanceof ApiError ? serverFieldError(error.code) ?? timeFieldError(error.code, error.details) : null
      setWeekly(weeklyRejection(error))
      if (error instanceof ApiError && error.code === 'booking_overlap') {
        setClash(driverName(values.driver_id))
        // Server hanya memberi booking_id; jam dan tujuannya diambil ulang lewat overlap-check (tidak untuk lintas hari).
        const found = overlapQuery && api.overlap ? await api.overlap(overlapQuery).then((r) => r.bookings, () => [] as AdminBooking[]) : []
        setSaveConflict({ key: conflictKey, message: error.message, bookings: found })
      } else if (error instanceof ApiError && error.code === 'booking_cancelled') {
        setCancelledElsewhere(true)
        onConflict?.()
      } else if (error instanceof ApiError && error.code === 'driver_change_running') {
        setRejected(error.message)
        onConflict?.()
      } else if (fieldError) {
        setErrors(fieldError)
        focusFirst(fieldError)
      } else {
        setFailed(true)
      }
    } finally {
      setSaving(false)
    }
  }

  // Untuk SelectField dan DateField: label dihubungkan lewat aria-labelledby.
  const customProps = (field: keyof BookingFormValues) => ({
    id: id(field),
    labelId: `${id(field)}-label`,
    invalid: Boolean(errors[field]),
    describedBy: errors[field] ? `${id(field)}-error` : undefined,
  })
  const fieldProps = (field: keyof BookingFormValues, hintId?: string) => ({
    id: id(field),
    'aria-invalid': errors[field] ? true : undefined,
    'aria-describedby': errors[field] ? `${id(field)}-error` : hintId,
  })
  const error = (field: keyof BookingFormValues) =>
    errors[field] ? <FieldError id={`${id(field)}-error`}>{errors[field]!}</FieldError> : null

  // Pratinjau mengikuti pesan server (backend/app/messages.py). Ganti driver berarti "Konfirmasi Pesanan" untuk driver baru (03 API, PATCH booking).
  const driverChanged = original !== null && values.driver_id !== original.driver_id
  // Pesanan baru, pindah driver, menunggu konfirmasi, atau jadwal Terjadwal yang diubah (FR-43) meminta /oke driver.
  const asksConfirm = !booking || driverChanged || booking.status === 'menunggu_konfirmasi' || (booking.status === 'terjadwal' && original !== null && scheduleEdited(values, original))
  const previewTitle = !booking || driverChanged ? 'Konfirmasi Pesanan' : asksConfirm ? 'Jadwal Diubah, Mohon Konfirmasi' : 'Jadwal Diubah'
  const categoryName = (value: string) => currentOptions?.categories.find((c) => String(c.id) === value)?.name ?? '-'
  const divisionName = (value: string) => divisions.find((d) => String(d.id) === value)?.name ?? '-'
  const auth = useAuth().state
  const viewer = auth.status === 'admin' ? { name: auth.admin.display_name, role: 'admin' as const } : auth.status === 'employee' ? { name: auth.employee.display_name, role: 'pegawai' as const } : { name: 'Admin', role: 'admin' as const }
  const creator = booking?.created_by ? { name: booking.created_by.name, role: booking.created_by.role === 'employee' ? 'pegawai' as const : booking.created_by.role === 'admin' ? 'admin' as const : viewer.role } : viewer
  const previewOf = (v: BookingFormValues) => previewMessage({
    title: previewTitle,
    asks: asksConfirm,
    v,
    now: { driver: drivers.find((driver) => String(driver.id) === v.driver_id)?.name ?? '-', division: divisionName(v.division_id), category: categoryName(v.category_id) },
    creator,
    hours: workHours?.date === v.start_date ? workHours : undefined,
    before: original && !driverChanged ? { v: original, names: { driver: '', division: divisionName(original.division_id), category: categoryName(original.category_id) } } : undefined,
  })
  const previews = (booking ? [{ key: 'ubah', v: values }] : days.map((v) => ({ key: v.start_date, v })))
    .filter(({ v }) => scheduleComplete(v) && v.destination.trim() && v.requester_name.trim())
    .map(({ key, v }) => ({ key, lines: previewOf(v) }))
  // FR-43: driver pesanan Sedang Jalan tidak bisa diganti; server tetap menolak dengan driver_change_running.
  const driverLocked = booking?.status === 'berjalan'
  // Driver yang belum terhubung Telegram tidak bisa dipesan (422 driver_not_linked), kecuali sebagai driver booking yang sedang diubah.
  const driverOptions: SelectOption[] = drivers.map((d) => {
    const reason = driverBlock(d.linked, stateOf.get(d.id))
    return {
      value: String(d.id),
      label: d.name,
      detail: d.vehicle_type,
      disabled: (reason !== null && d.id !== booking?.driver.id) || (driverLocked && d.id !== booking?.driver.id),
      badge: reason ? <span className="field__hint">{reason}</span> : undefined,
    }
  })
  // Booking milik driver yang kemudian Cuti atau nonaktif tetap bisa diubah tanpa mengganti driver.
  if (booking && !drivers.some((d) => d.id === booking.driver.id)) {
    driverOptions.unshift({ value: String(booking.driver.id), label: booking.driver.name, detail: booking.driver.vehicle_type })
  }

  function typeChoice(v: BookingFormValues, index: number) {
    const closed = v.start_date === today && fullDayClosed
    return (
      <>
        <fieldset className="choice-cards booking-form__type">
          <legend className="field__label">Tipe Jadwal</legend>
          {(['per_jam', 'full_day'] as const).map((type) => (
            <label key={type} className={v.schedule_type === type ? 'is-selected' : ''}>
              <input type="radio" name={`${idBase}-type-${index}`} checked={v.schedule_type === type} disabled={type === 'full_day' && closed} onChange={() => setDay(index, v.start_date, 'schedule_type', type)} />
              {type === 'per_jam' ? 'Per Jam' : 'Full Day'}
            </label>
          ))}
        </fieldset>
        {closed && <p className="field__hint">Jam kerja hari ini sudah habis, jadi Full Day untuk hari ini tidak bisa dipilih.</p>}
      </>
    )
  }

  // Isian satu tanggal: driver, jam, kategori, dan tujuan.
  function dayFields(v: BookingFormValues, index: number, errs: BookingFormErrors) {
    const date = v.start_date
    const fid = (field: keyof BookingFormValues) => dayId(index, field)
    const custom = (field: keyof BookingFormValues) => ({
      id: fid(field), labelId: `${fid(field)}-label`, invalid: Boolean(errs[field]), describedBy: errs[field] ? `${fid(field)}-error` : undefined,
    })
    const err = (field: keyof BookingFormValues) => errs[field] ? <FieldError id={`${fid(field)}-error`}>{errs[field]!}</FieldError> : null
    const put = (field: Exclude<keyof DayValues, 'schedule_type'>) => (value: string) => setDay(index, date, field, value)
    const categories = (currentOptions?.categories ?? []).map((item) => ({ value: String(item.id), label: item.name }))
    return (
      <>
        <Field label="Driver" htmlFor={fid('driver_id')}>
          <SelectField {...custom('driver_id')} value={v.driver_id} options={driverOptions} placeholder="Pilih Driver"
            footer={driverLocked ? 'Driver tidak bisa diganti selama pesanan Sedang Jalan.' : 'Hanya driver Aktif, tidak Cuti, dan sudah terhubung ke Telegram.'} onChange={put('driver_id')} />
          {err('driver_id')}
        </Field>

        {v.schedule_type === 'full_day' ? null : isMultiDay(v) ? (
          <DaySlotFields
            idBase={idBase}
            slots={slotsFor(v)}
            error={errs.day_slots}
            onChange={(slotDate, field, value) => set('day_slots', slotsFor(values).map((slot) => (slot.date === slotDate ? { ...slot, [field]: value } : slot)))}
          />
        ) : (
          <>
            <div className="field-row">
              <Field label="Jam Mulai" htmlFor={fid('start_time')}>
                <TimeField id={fid('start_time')} value={v.start_time} choices={timeChoices(START_TIMES, v.start_time)} placeholder="Pilih Jam"
                  invalid={Boolean(errs.start_time)} describedBy={errs.start_time ? `${fid('start_time')}-error` : undefined} onChange={put('start_time')} />
                {err('start_time')}
              </Field>
              <Field label="Jam Selesai" htmlFor={fid('end_time')}>
                <TimeField id={fid('end_time')} value={v.end_time} choices={timeChoices(END_TIMES, v.end_time)} placeholder="Pilih Jam" open midnight
                  invalid={Boolean(errs.end_time)} describedBy={errs.end_time ? `${fid('end_time')}-error` : undefined} onChange={put('end_time')} />
                {err('end_time')}
              </Field>
            </div>
            <p className="field__hint">Pilih Sampai Selesai jika jam selesai belum diketahui. Driver terpakai sampai 24:00.</p>
          </>
        )}

        <Field label="Kategori Tujuan" htmlFor={fid('category_id')}>
          {api.createCategory ? (
            <ComboField
              {...custom('category_id')}
              value={v.category_id}
              options={categories}
              placeholder="Pilih atau ketik kategori"
              emptyText={categoryEmptyText(Boolean(values.division_id))}
              onChange={put('category_id')}
              onCreate={creating || !values.division_id ? undefined : (name) => void createCategory(name, put('category_id'))}
            />
          ) : (
            <SelectField {...custom('category_id')} value={v.category_id} options={categories} placeholder="Pilih kategori" onChange={put('category_id')} />
          )}
          {err('category_id')}
          {createError && <FieldError id={`${fid('category_id')}-create-error`}>{createError}</FieldError>}
        </Field>

        <Field label="Lokasi Tujuan" htmlFor={fid('destination')}>
          <input id={fid('destination')} aria-invalid={errs.destination ? true : undefined} aria-describedby={errs.destination ? `${fid('destination')}-error` : undefined}
            className="field__input" value={v.destination} maxLength={200} placeholder="Contoh: Bandara Soekarno-Hatta" onChange={(e) => put('destination')(e.target.value)} />
          {err('destination')}
        </Field>
      </>
    )
  }

  const conflictBanner = conflictOnSave && (
    <Banner tone="danger" title={booking ? 'Perubahan Belum Tersimpan' : 'Pesanan Belum Tersimpan'}>
      <span className="booking-form__overlap">{conflictOnSave.message}</span>
      {conflictOnSave.bookings.map((b) => (
        <span key={b.id} className="booking-form__overlap">{overlapLine(b)}</span>
      ))}
    </Banner>
  )

  const form = (
      <form className="booking-form__fields" onSubmit={submit} noValidate>
        {cancelledElsewhere && (
          <Banner tone="danger" title="Perubahan Belum Tersimpan">Pesanan ini sudah dibatalkan, jadi perubahan tidak bisa disimpan.</Banner>
        )}
        {failed &&
          (booking ? (
            <Banner tone="danger" title="Perubahan Belum Tersimpan">Perubahan belum tersimpan. Isian Anda tetap ada. Coba lagi.</Banner>
          ) : (
            <Banner tone="danger" title="Pesanan Belum Tersimpan">Pesanan belum tersimpan, coba lagi. Isian Anda tetap ada.</Banner>
          ))}
        {booking && conflictBanner}

        <Field label="Pemesan" htmlFor={id('requester_employee_id')}>
          {requester ? (
            <input {...fieldProps('requester_employee_id')} className="field__input" value={`${requester.name} (${requester.npp})`} disabled />
          ) : (
            <ComboField {...customProps('requester_employee_id')} value={values.requester_employee_id}
              options={employees.state.status === 'ready' ? employees.state.data.items.filter((item) => item.is_active).map((item) => { const div = divisions.find((d) => d.id === item.division_id)?.name ?? ''; return { value: String(item.id), label: `${item.display_name} - ${div}`, search: `${item.npp} ${div}` } }) : []}
              placeholder={employees.state.status === 'error' ? 'Gagal memuat pegawai' : 'Cari nama, NPP, atau divisi'}
              emptyText="Pegawai tidak ditemukan."
              onChange={(value) => {
                const employee = employees.state.status === 'ready' ? employees.state.data.items.find((item) => String(item.id) === value) : undefined
                if (employee) setValues((v) => ({ ...v, requester_employee_id: value, requester_name: employee.display_name, division_id: String(employee.division_id), category_id: String(employee.division_id) === v.division_id ? v.category_id : '' }))
              }} />
          )}
          {error('requester_employee_id')}
          {employees.state.status === 'error' && <Button onClick={employees.reload}>Coba Lagi</Button>}
        </Field>

        <Field label="Divisi" htmlFor={id('division_id')}>
          <input {...fieldProps('division_id', `${id('division_id')}-hint`)} className="field__input" value={division?.name ?? ''} disabled />
          <p id={`${id('division_id')}-hint`} className="field__hint">{!division ? 'Terisi otomatis setelah pemesan dipilih.' : requester ? 'Divisi dari profil Anda.' : 'Terisi otomatis dari pemesan.'}</p>
          {error('division_id')}
        </Field>

        {!dates && typeChoice(values, 0)}

        <Field label="Tanggal Mulai" htmlFor={id('start_date')}>
          <DateField {...customProps('start_date')} value={values.start_date} today={today} minDate={pastAllowed ? undefined : today} onChange={(v) => setValues((c) => withStartDate(c, v))} />
          {error('start_date')}
        </Field>

        {(!booking || legacyMulti) && (
          <Field label="Tanggal Selesai" htmlFor={id('end_date')}>
            <DateField {...customProps('end_date')} value={values.end_date} today={today} minDate={values.start_date || today} onChange={(v) => set('end_date', v)} />
            {error('end_date')}
          </Field>
        )}

        {!dates && values.schedule_type === 'full_day' && (
          <p className="field__hint booking-form__workhours">{workHours ? `Jam kerja ${workHoursLabel(workHours)}. ` : ''}Full day memakai jam kerja tiap tanggal.</p>
        )}

        {optionError && <Banner tone="danger" title="Pilihan tujuan belum bisa diproses" action={<Button onClick={() => setOptionsAttempt((attempt) => attempt + 1)}>Coba Lagi</Button>}>Periksa divisi dan coba lagi.</Banner>}

        {dates ? days.map((day, index) => (
          <fieldset key={day.start_date} className="day-card">
            <legend className="day-card__title">{`${shortDay(day.start_date)} ${day.start_date.slice(0, 4)}`}</legend>
            {dayErrors[index]?.start_date && <FieldError id={dayId(index, 'start_date')}>{dayErrors[index].start_date!}</FieldError>}
            {typeChoice(day, index)}
            {day.schedule_type === 'full_day' && <p className="field__hint">Full Day memakai jam kerja tanggal ini.</p>}
            {dayFields(day, index, dayErrors[index] ?? {})}
          </fieldset>
        )) : dayFields(values, 0, errors)}

        <Field label="Catatan (opsional)" htmlFor={id('notes')}>
          <textarea
            {...fieldProps('notes', `${id('notes')}-hint`)}
            className="field__input booking-form__notes"
            value={values.notes}
            rows={4}
            placeholder="Contoh: Jemput tamu di lobi"
            onChange={(e) => set('notes', e.target.value)}
          />
          <div className="booking-form__notes-meta">
            {error('notes') ?? (
              <p id={`${id('notes')}-hint`} className="field__hint">
                Catatan ikut terkirim ke driver dan terlihat oleh siapa pun yang membuka website. Jangan menulis data sensitif
                seperti nomor telepon pribadi, data peserta, atau informasi rahasia.
              </p>
            )}
            <span className={`field__hint${values.notes.length > NOTES_MAX ? ' is-over' : ''}`} aria-live="polite">
              {values.notes.length}/{NOTES_MAX}
            </span>
          </div>
        </Field>

        {blocked && (
          <Banner tone="danger" title="Driver sudah punya pesanan pada waktu ini.">
            {overlaps.map((b) => (
              <span key={b.id} className="booking-form__overlap">{overlapLine(b)}</span>
            ))}
            <span className="booking-form__overlap">Pilih jam lain atau driver lain.</span>
          </Banner>
        )}
        {!booking && conflictBanner}

        {previews.length > 0 && (
          <div className="message-preview">
            <p className="field__label">Pesan yang Diterima Driver</p>
            <p className="field__hint">Pratinjau, Bukan Data Nyata</p>
            {previews.map(({ key, lines }) => (
              <div key={key} className="message-preview__bubble">
                <p className="message-preview__title">{lines[0]}</p>
                {lines.slice(1).map((line, index) => (line === '---' ? <hr key={index} /> : line === '' ? <br key={index} /> : <p key={index}>{line}</p>))}
              </div>
            ))}
          </div>
        )}

        {booking ? (
          <>
            <p className="field__hint">Perubahan otomatis dikirim ke driver.</p>
            <div className="detail__actions">
              <Button onClick={onCancel} disabled={saving}>Batal</Button>
              <SubmitButton saving={saving} disabled={saveDisabled}>Simpan Perubahan</SubmitButton>
            </div>
          </>
        ) : (
          <SubmitButton saving={saving} disabled={saveDisabled} full>{dates ? `Simpan ${days.length} Pesanan` : 'Simpan dan Kirim ke Driver'}</SubmitButton>
        )}
      </form>
  )

  // Di luar dialog Ubah: Esc pada pop up tidak boleh ikut menutup dialog di bawahnya.
  const popups = (
    <>
      {weekly && (
        <ConfirmDialog title="Pesanan Ditolak" cancelLabel="Tutup" busy={false} error={null} onCancel={() => setWeekly(null)}>
          <p>Driver {weekly.driver} sudah punya pesanan kategori "{weekly.category}" pada {formatLongDate(weekly.date)}. Kategori yang sama tidak bisa dipesan di hari lain pada minggu kerja itu.</p>
          <p>{booking ? 'Perubahan tidak disimpan.' : 'Tidak ada pesanan yang dibuat.'} Pilih driver, kategori, atau tanggal lain.</p>
        </ConfirmDialog>
      )}
      {rejected && (
        <ConfirmDialog title="Perubahan Ditolak" cancelLabel="Tutup" busy={false} error={null} onCancel={() => setRejected(null)}>
          <p>{rejected}</p>
          <p>Perubahan tidak disimpan.</p>
        </ConfirmDialog>
      )}
      {clash && (
        <ConfirmDialog title="Jadwal Bentrok" cancelLabel="Tutup" busy={false} error={null} onCancel={() => setClash(null)}>
          <p>Tidak bisa pilih jadwal, driver {clash} sudah dipesan di jadwal yang Anda pilih.</p>
          <p>{booking ? 'Perubahan tidak disimpan.' : 'Tidak ada pesanan yang dibuat.'}</p>
        </ConfirmDialog>
      )}
      {askRunning && (
        <ConfirmDialog title="Driver Sedang Jalan" cancelLabel="Belum" confirmLabel="Sudah" busy={false} error={null}
          onCancel={() => setAskRunning(false)} onConfirm={() => { setAskRunning(false); void send(true) }}>
          <p>Driver sedang dalam perjalanan, apakah Anda sudah konfirmasi ke driver?</p>
        </ConfirmDialog>
      )}
      {allRunning && grabInfo && !grabClosed && (
        <ConfirmDialog title="Semua Driver Sedang Jalan" cancelLabel="Tutup" busy={false} error={null} onCancel={() => setGrabClosed(true)}
          {...(grabInfo.configured ? { confirmLabel: `Chat ${grabInfo.display_name}`, confirmHref: `${grabPath}/chat` } : {})}>
          <p>Mohon maaf semua driver saat ini sedang dalam perjalanan, silakan {grabInfo.configured ? `chat ${grabInfo.display_name}` : 'hubungi admin'} untuk permintaan kode Grab Bisnis.</p>
        </ConfirmDialog>
      )}
    </>
  )

  if (!booking) {
    return (
      <>
      {popups}
      <section className="panel booking-form" aria-labelledby={`${idBase}-title`}>
        <h2 id={`${idBase}-title`} className="panel__title">Pesanan Baru</h2>
        {form}
      </section>
      </>
    )
  }
  return (
    <>
    {popups}
    <EditDialog
      title="Ubah Pesanan"
      subtitle={`${shortDay(booking.start_at.slice(0, 10))} · ${booking.driver.name}`}
      busy={saving}
      onCancel={() => onCancel?.()}
    >
      {form}
    </EditDialog>
    </>
  )
}

// Pegawai tidak bisa mengelola driver, jadi tanpa tombol dan diarahkan ke admin (JAPRI-191).
export function NoActiveDriver({ employee = false }: { employee?: boolean }) {
  return (
    <section className="panel booking-form" aria-labelledby="no-driver-title">
      <h2 className="panel__title">Pesanan Baru</h2>
      <div className="state-panel state-panel--center state-panel--flat">
        <span className="state-panel__icon"><Icon name="car" size={24} /></span>
        <h3 id="no-driver-title" className="state-panel__title">Belum Ada Driver Aktif</h3>
        {employee ? (
          <p className="state-panel__body">Belum ada driver yang bisa dipesan. Hubungi admin bila perlu kendaraan.</p>
        ) : (
          <>
            <p className="state-panel__body">Tambahkan atau aktifkan driver dulu sebelum membuat pesanan.</p>
            <Link className="btn btn--primary" to="/admin/driver">Ke Kelola Driver</Link>
          </>
        )}
      </div>
    </section>
  )
}

function SubmitButton({ saving, disabled, full, children }: { saving: boolean; disabled?: boolean; full?: boolean; children: string }) {
  return (
    <Button type="submit" variant="primary" className={full ? 'btn--full' : undefined} disabled={saving || disabled} aria-busy={saving}>
      {saving ? (
        <>
          <span className="spinner" aria-hidden="true" />
          Menyimpan...
        </>
      ) : (
        children
      )}
    </Button>
  )
}

// S6: jendela di desktop, lembar bawah di mobile.
function EditDialog({
  title,
  subtitle,
  busy,
  onCancel,
  children,
}: {
  title: string
  subtitle: string
  busy: boolean
  onCancel: () => void
  children: ReactNode
}) {
  return (
    <Popup title={title} subtitle={subtitle} className="confirm-dialog booking-edit" busy={busy} onClose={onCancel}>
      {children}
    </Popup>
  )
}
