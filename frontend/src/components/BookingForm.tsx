import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { fetchEmployees, type BookingApi, type BookingSaved, type Category } from '../api/admin'
import { ApiError, isAbortError } from '../api/client'
import type { AdminBooking, EmployeeAccount } from '../api/types'
import { isIsoDate } from '../lib/date'
import { overlapLine } from '../lib/bookings'
import {
  bookingPayload,
  changedBookingFields,
  changeLabels,
  emptyBooking,
  END_TIMES,
  NOTES_MAX,
  dayRange,
  isMultiDay,
  overlapParams,
  previewLines,
  scheduleComplete,
  shortDay,
  slotsFor,
  START_TIMES,
  timeChoices,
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
import { ComboField, DateField, Field, FieldError, SelectField, type SelectOption } from './Fields'
import { Button } from './Button'
import { Icon } from './Icon'
import { useResource } from '../hooks/useResource'
import { formatClock } from '../lib/date'

const FIELD_ORDER: (keyof BookingFormValues)[] = [
  'driver_id', 'requester_employee_id', 'division_id', 'category_id', 'destination', 'start_date', 'end_date', 'start_time', 'end_time', 'notes',
]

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
  if (code === 'weekly_category_limit') return { category_id: 'Driver sudah menerima kategori ini dalam minggu kerja yang sama.' }
  if (code === 'destination_option_invalid') return { category_id: 'Kategori tidak tersedia untuk divisi ini.' }
  return null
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
  onSaved: (saved: BookingSaved) => void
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

  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)
  const createCategory = async (name: string) => {
    if (!api.createCategory || creating) return
    setCreating(true)
    setCreateError(null)
    try {
      const created = await api.createCategory(name, values.division_id)
      setOptions((current) => (current && !current.categories.some((c) => c.id === created.id)
        ? { ...current, categories: [...current.categories, created] }
        : current))
      set('category_id', String(created.id))
    } catch (error) {
      setCreateError(error instanceof ApiError && error.code === 'destination_option_exists'
        ? 'Kategori ini sudah ada tetapi dinonaktifkan. Hubungi admin.'
        : 'Kategori belum bisa ditambahkan. Coba lagi.')
    } finally {
      setCreating(false)
    }
  }

  const currentOptions = options?.division === values.division_id ? options : null
  const division = divisions.find((d) => String(d.id) === values.division_id)
  const payload = bookingPayload(values)
  // Pengecekan bentrok belum mengenal jam per hari (overlap-check memakai satu rentang), jadi lintas hari tidak diperiksa di depan.
  const overlapQuery = scheduleComplete(values) && !isMultiDay(values) && (values.schedule_type === 'full_day' || values.end_time)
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

  const overlaps = overlap && overlap.key === overlapKey ? overlap.bookings.filter((item) => item.end_at !== null) : []
  // PATCH hanya memeriksa bentrok bila driver atau jadwal berubah (03 API bagian 6).
  const scheduleChanged =
    !original ||
    (['driver_id', 'start_date', 'end_date', 'start_time', 'end_time', 'schedule_type', 'day_slots'] as const).some((k) => JSON.stringify(values[k]) !== JSON.stringify(original[k]))
  const conflictOnSave = saveConflict && saveConflict.key === conflictKey ? saveConflict : null
  const blocked = scheduleChanged && overlaps.length > 0 && !conflictOnSave
  // Setelah 409 bentrok, mencoba lagi pasti gagal: simpan nonaktif sampai driver atau jadwal diganti (keputusan PO).
  const saveDisabled = blocked || conflictOnSave !== null
  // Booking lama yang tanggalnya sudah lewat tetap bisa diubah tanpa mengganti tanggal (sama dengan server).
  const pastAllowed = original !== null && original.start_date < today
  const set = <K extends keyof BookingFormValues>(field: K, value: BookingFormValues[K]) =>
    setValues((current) => ({ ...current, [field]: value }))

  const focusFirst = (found: BookingFormErrors) => {
    const first = FIELD_ORDER.find((field) => found[field])
    if (first) document.getElementById(id(first))?.focus()
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    // Saat mengubah, tanggal lampau hanya ditolak bila tanggal mulai diganti (sama dengan server).
    const found = validateBooking(values, today, !original || values.start_date !== original.start_date || values.start_time !== original.start_time, formatClock(new Date().toISOString()))
    setErrors(found)
    if (Object.keys(found).length > 0) return focusFirst(found)
    if (saveDisabled) return
    setSaving(true)
    setFailed(false)
    try {
      if (booking && original) {
        const changes = changedBookingFields(values, original)
        if (Object.keys(changes).length === 0) return onCancel?.()
        return onSaved(await api.update(booking.id, changes))
      }
      const saved = await api.create(payload)
      // Driver dan tanggal tetap, isian lain dikosongkan untuk booking berikutnya (S5 Sukses menyimpan).
      setValues({ ...emptyBooking(values.start_date), ...selfValues(), driver_id: values.driver_id })
      setErrors({})
      onSaved(saved)
    } catch (error) {
      const fieldError = error instanceof ApiError ? serverFieldError(error.code) : null
      if (error instanceof ApiError && error.code === 'booking_overlap') {
        // Server hanya memberi booking_id; jam dan tujuannya diambil ulang lewat overlap-check (tidak untuk lintas hari).
        const found = overlapQuery && api.overlap ? await api.overlap(overlapQuery).then((r) => r.bookings, () => [] as AdminBooking[]) : []
        setSaveConflict({ key: conflictKey, message: error.message, bookings: found })
      } else if (error instanceof ApiError && error.code === 'booking_cancelled') {
        setCancelledElsewhere(true)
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

  // Pratinjau mengikuti pesan server: ganti driver berarti "Jadwal baru" untuk driver baru (03 API, PATCH booking).
  const driverChanged = original !== null && values.driver_id !== original.driver_id
  const changed = original && !driverChanged ? changeLabels(changedBookingFields(values, original)) : []
  // Booking baru dan booking yang pindah driver meminta /oke driver; booking menunggu konfirmasi yang diubah juga (messages.py).
  const asksConfirm = !booking || driverChanged || booking.status === 'menunggu_konfirmasi'
  const previewTitle = !booking || driverChanged
    ? 'Konfirmasi Pesanan'
    : asksConfirm
      ? 'Jadwal diubah, mohon konfirmasi'
      : 'Jadwal diubah'
  const previewExtra = [
    ...(changed.length > 0 ? [`Berubah: ${changed.join(', ')}`] : []),
    ...(asksConfirm ? ['Balas /oke untuk menerima jadwal ini.'] : []),
  ]
  const previewContent = !booking ? [
    `Driver: ${drivers.find((driver) => String(driver.id) === values.driver_id)?.name ?? '-'}`,
    `Hari: ${values.start_date ? dayRange(values) : '-'}`,
    ...(isMultiDay(values)
      ? slotsFor(values).map((slot) => `${shortDay(slot.date)}: ${slot.start_time} sampai ${slot.end_time}`)
      : [`Jam: ${values.schedule_type === 'full_day' ? (workHours?.start ?? 'jam kerja') : values.start_time} sampai ${values.schedule_type === 'full_day' ? (workHours?.end ?? 'selesai') : ('end_time' in payload && payload.end_time ? payload.end_time : 'selesai')}`]),
    `Pemesan: ${values.requester_name.trim()} (${division?.name ?? '-'})`,
    `Tujuan: ${values.destination.trim()}`,
    `Catatan: ${values.notes.trim() || '-'}`,
  ] : previewLines(values, division?.name ?? '', workHours)
  // Driver yang belum terhubung Telegram tidak bisa dipesan (422 driver_not_linked), kecuali sebagai driver booking yang sedang diubah.
  const driverOptions: SelectOption[] = drivers.map((d) => ({
    value: String(d.id),
    label: d.name,
    detail: d.vehicle_type,
    disabled: !d.linked && d.id !== booking?.driver.id,
    badge: d.linked ? undefined : <span className="field__hint">Belum terhubung</span>,
  }))
  // Booking milik driver yang kemudian Cuti atau nonaktif tetap bisa diubah tanpa mengganti driver.
  if (booking && !drivers.some((d) => d.id === booking.driver.id)) {
    driverOptions.unshift({ value: String(booking.driver.id), label: booking.driver.name, detail: booking.driver.vehicle_type })
  }

  const conflictBanner = conflictOnSave && (
    <Banner tone="danger" title={booking ? 'Perubahan belum tersimpan' : 'Pesanan belum tersimpan'}>
      <span className="booking-form__overlap">{conflictOnSave.message}</span>
      {conflictOnSave.bookings.map((b) => (
        <span key={b.id} className="booking-form__overlap">{overlapLine(b)}</span>
      ))}
    </Banner>
  )

  const form = (
      <form className="booking-form__fields" onSubmit={submit} noValidate>
        {cancelledElsewhere && (
          <Banner tone="danger" title="Perubahan belum tersimpan">Pesanan ini sudah dibatalkan, jadi perubahan tidak bisa disimpan.</Banner>
        )}
        {failed &&
          (booking ? (
            <Banner tone="danger" title="Perubahan belum tersimpan">Perubahan belum tersimpan. Isian Anda tetap ada. Coba lagi.</Banner>
          ) : (
            <Banner tone="danger" title="Pesanan belum tersimpan">Pesanan belum tersimpan, coba lagi. Isian Anda tetap ada.</Banner>
          ))}
        {booking && conflictBanner}

        <Field label="Driver" htmlFor={id('driver_id')}>
          <SelectField
            {...customProps('driver_id')}
            value={values.driver_id}
            options={driverOptions}
            placeholder="Pilih driver"
            footer="Hanya driver Aktif, tidak Cuti, dan sudah terhubung ke Telegram."
            onChange={(v) => set('driver_id', v)}
          />
          {error('driver_id')}
        </Field>

        <Field label="Pemesan" htmlFor={id('requester_employee_id')}>
          {requester ? (
            <input {...fieldProps('requester_employee_id')} className="field__input" value={`${requester.name} (${requester.npp})`} readOnly />
          ) : (
            <ComboField {...customProps('requester_employee_id')} value={values.requester_employee_id}
              options={employees.state.status === 'ready' ? employees.state.data.items.filter((item) => item.is_active).map((item) => { const div = divisions.find((d) => d.id === item.division_id)?.name ?? ''; return { value: String(item.id), label: `${item.display_name} - ${div}`, search: `${item.npp} ${div}` } }) : []}
              placeholder={employees.state.status === 'error' ? 'Gagal memuat pegawai' : 'Cari nama, NPP, atau divisi'}
              emptyText="Pegawai tidak ditemukan."
              onChange={(value) => {
                const employee = employees.state.status === 'ready' ? employees.state.data.items.find((item) => String(item.id) === value) : undefined
                if (employee) setValues((v) => ({ ...v, requester_employee_id: value, requester_name: employee.display_name, division_id: String(employee.division_id), category_id: '' }))
              }} />
          )}
          {error('requester_employee_id')}
          {employees.state.status === 'error' && <Button onClick={employees.reload}>Coba lagi</Button>}
        </Field>

        <Field label="Divisi" htmlFor={id('division_id')}>
          <input {...fieldProps('division_id', `${id('division_id')}-hint`)} className="field__input" value={division?.name ?? ''} disabled />
          <p id={`${id('division_id')}-hint`} className="field__hint">{requester ? 'Divisi dari profil Anda.' : 'Terisi otomatis dari pemesan. Tidak bisa diubah.'}</p>
          {error('division_id')}
        </Field>

        <Field label="Kategori tujuan" htmlFor={id('category_id')}>
          {api.createCategory ? (
            <ComboField
              {...customProps('category_id')}
              value={values.category_id}
              options={(currentOptions?.categories ?? []).map((item) => ({ value: String(item.id), label: item.name }))}
              placeholder="Pilih atau ketik kategori"
              emptyText="Kategori tidak ditemukan."
              onChange={(value) => set('category_id', value)}
              onCreate={creating || !values.division_id ? undefined : (name) => void createCategory(name)}
            />
          ) : (
            <SelectField {...customProps('category_id')} value={values.category_id} options={(currentOptions?.categories ?? []).map((item) => ({ value: String(item.id), label: item.name }))} placeholder="Pilih kategori" onChange={(value) => set('category_id', value)} />
          )}
          {error('category_id')}
          {createError && <FieldError id={`${id('category_id')}-create-error`}>{createError}</FieldError>}
        </Field>
        {optionError && <Banner tone="danger" title="Pilihan tujuan belum bisa diproses" action={<Button onClick={() => setOptionsAttempt((attempt) => attempt + 1)}>Coba lagi</Button>}>Periksa divisi dan coba lagi.</Banner>}

        <Field label="Lokasi tujuan" htmlFor={id('destination')}>
          <input {...fieldProps('destination', `${id('destination')}-hint`)} className="field__input" value={values.destination} maxLength={200} placeholder="Contoh: Bandara Soekarno-Hatta" onChange={(e) => set('destination', e.target.value)} />
          <p id={`${id('destination')}-hint`} className="field__hint">Tulis alamat atau nama tempat tujuan.</p>
          {error('destination')}
        </Field>

        <fieldset className="choice-cards booking-form__type">
          <legend className="field__label">Tipe jadwal</legend>
          {(['per_jam', 'full_day'] as const).map((type) => (
            <label key={type} className={values.schedule_type === type ? 'is-selected' : ''}>
              <input type="radio" name={`${idBase}-type`} checked={values.schedule_type === type} onChange={() => set('schedule_type', type)} />
              {type === 'per_jam' ? 'Per jam' : 'Full day'}
            </label>
          ))}
        </fieldset>

        <Field label="Tanggal" htmlFor={id('start_date')}>
          <DateField {...customProps('start_date')} value={values.start_date} today={today} minDate={pastAllowed ? undefined : today} onChange={(v) => setValues((c) => withStartDate(c, v))} />
          {error('start_date')}
        </Field>

        <Field label="Tanggal selesai" htmlFor={id('end_date')}>
          <DateField {...customProps('end_date')} value={values.end_date} today={today} minDate={values.start_date || today} onChange={(v) => set('end_date', v)} />
          {error('end_date')}
        </Field>

        {values.schedule_type === 'full_day' ? (
          <p className="field__hint booking-form__workhours">{workHours ? `Jam kerja ${workHoursLabel(workHours)}. ` : ''}Full day memakai jam mulai hari pertama dan jam selesai hari terakhir.</p>
        ) : isMultiDay(values) ? (
          <DaySlotFields
            idBase={idBase}
            slots={slotsFor(values)}
            error={errors.day_slots}
            onChange={(date, field, value) => set('day_slots', slotsFor(values).map((slot) => (slot.date === date ? { ...slot, [field]: value } : slot)))}
          />
        ) : (
          <>
            <div className="field-row">
              <Field label="Jam mulai" htmlFor={id('start_time')}>
                <SelectField
                  {...customProps('start_time')}
                  value={values.start_time}
                  options={timeChoices(START_TIMES, values.start_time).map((t) => ({ value: t, label: t, disabled: values.start_date === today && t < formatClock(new Date().toISOString()) && t !== original?.start_time }))}
                  placeholder="Pilih jam"
                  onChange={(v) => set('start_time', v)}
                />
                {error('start_time')}
              </Field>
              <Field label="Jam selesai (opsional)" htmlFor={id('end_time')}>
                <SelectField
                  {...customProps('end_time')}
                  value={values.end_time}
                  options={[{ value: '', label: 'Sampai Selesai' }, ...timeChoices(END_TIMES, values.end_time).map((t) => ({ value: t, label: t }))]}
                  placeholder="Sampai Selesai"
                  onChange={(v) => set('end_time', v)}
                />
                {error('end_time')}
              </Field>
            </div>
            <p className="field__hint">Pilih Sampai Selesai jika jam selesai belum diketahui.</p>
          </>
        )}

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

        {scheduleComplete(values) && values.destination.trim() && values.requester_name.trim() && (
          <div className="message-preview">
            <p className="field__label">Pesan yang diterima driver</p>
            <p className="field__hint">Pratinjau, bukan data nyata</p>
            <div className="message-preview__bubble">
              <p className="message-preview__title">{previewTitle}</p>
              {[...previewContent, ...previewExtra].map((line) => <p key={line}>{line}</p>)}
            </div>
          </div>
        )}

        {booking ? (
          <>
            <p className="field__hint">Perubahan otomatis dikirim ke driver.</p>
            <div className="detail__actions confirm-dialog__actions">
              <Button onClick={onCancel} disabled={saving}>Batal</Button>
              <SubmitButton saving={saving} disabled={saveDisabled}>Simpan perubahan</SubmitButton>
            </div>
          </>
        ) : (
          <SubmitButton saving={saving} disabled={saveDisabled} full>Simpan dan kirim ke driver</SubmitButton>
        )}
      </form>
  )

  if (!booking) {
    return (
      <section className="panel booking-form" aria-labelledby={`${idBase}-title`}>
        <h2 id={`${idBase}-title`} className="panel__title">Pesanan Baru</h2>
        {form}
      </section>
    )
  }
  return (
    <EditDialog
      title="Ubah Pesanan"
      subtitle={`${shortDay(booking.start_at.slice(0, 10))} · ${booking.driver.name}`}
      busy={saving}
      onCancel={() => onCancel?.()}
    >
      {form}
    </EditDialog>
  )
}

export function NoActiveDriver() {
  return (
    <section className="panel booking-form" aria-labelledby="no-driver-title">
      <h2 className="panel__title">Pesanan Baru</h2>
      <div className="state-panel state-panel--center state-panel--flat">
        <span className="state-panel__icon"><Icon name="car" size={20} /></span>
        <h3 id="no-driver-title" className="state-panel__title">Belum Ada Driver Aktif</h3>
        <p className="state-panel__body">Tambahkan atau aktifkan driver dulu sebelum membuat pesanan.</p>
        <Link className="btn btn--primary" to="/admin/driver">Ke Kelola Driver</Link>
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
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => opener?.focus()
  }, [opener])

  const cancel = () => {
    if (!busy) onCancel()
  }

  return (
    <dialog
      ref={ref}
      className="detail confirm-dialog booking-edit"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <div className="detail__inner booking-edit__inner">
        <div className="session-dialog__head">
          <div>
            <h2 id={titleId} className="detail__title">{title}</h2>
            <p className="field__hint">{subtitle}</p>
          </div>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={cancel} disabled={busy}>
            <Icon name="close" size={16} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
