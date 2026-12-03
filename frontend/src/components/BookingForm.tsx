import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { checkOverlap, createBooking, updateBooking, fetchEmployees, fetchDestinationOptions, createDestinationOption, type BookingSaved, type DestinationKind, type DestinationOption } from '../api/admin'
import { ApiError, isAbortError } from '../api/client'
import type { AdminBooking, AdminDriver } from '../api/types'
import { overlapLine } from '../lib/bookings'
import {
  bookingPayload,
  changedBookingFields,
  changeLabels,
  emptyBooking,
  END_TIMES,
  NOTES_MAX,
  overlapParams,
  previewLines,
  scheduleComplete,
  shortDay,
  START_TIMES,
  timeChoices,
  validateBooking,
  valuesFromBooking,
  workHoursLabel,
  type BookingFormErrors,
  type BookingFormValues,
} from '../lib/bookingForm'
import { Banner } from './Banner'
import { DateField, SelectField, type SelectOption } from './Fields'
import { Button } from './Button'
import { Icon } from './Icon'
import { useResource } from '../hooks/useResource'
import { formatLongDate } from '../lib/date'
import { WORK_END, WORK_START } from '../config'

const FIELD_ORDER: (keyof BookingFormValues)[] = [
  'driver_id', 'requester_employee_id', 'category_id', 'division_id', 'start_date', 'start_time', 'end_time', 'destination', 'notes',
]

// Galat 422 server yang punya tempat di isian. Selain ini tampil sebagai banner gagal simpan.
function serverFieldError(code: string | null, details?: unknown): BookingFormErrors | null {
  if (code === 'booking_in_past') return { start_date: 'Booking tidak bisa untuk tanggal yang sudah lewat.' }
  if (code === 'driver_start_too_early') return { start_time: 'Jam mulai lebih awal dari jam tersedia driver.' }
  if (code === 'driver_on_leave') return { driver_id: 'Driver sedang Cuti. Pilih driver lain.' }
  if (code === 'driver_inactive' || code === 'driver_not_found') return { driver_id: 'Driver tidak aktif. Pilih driver lain.' }
  if (code === 'driver_not_linked') return { driver_id: 'Driver belum terhubung ke Telegram. Pilih driver lain.' }
  if (code === 'division_invalid') return { division_id: 'Pilih divisi.' }
  if (code === 'employee_invalid') return { requester_employee_id: 'Pilih pegawai aktif.' }
  if (code === 'weekly_category_limit') return { category_id: 'Driver sudah menerima kategori ini dalam minggu kerja yang sama.' }
  if (code === 'destination_option_invalid') {
    const location = Array.isArray(details) && details.some((item: unknown) => typeof item === 'object' && item !== null && 'field' in item && item.field === 'location_id')
    return location ? { destination: 'Tujuan tidak tersedia untuk divisi ini.' } : { category_id: 'Kategori tidak tersedia untuk divisi ini.' }
  }
  return null
}

// S5 Booking baru, atau S6 Ubah booking di dalam dialog bila `booking` diisi.
// `drivers` sudah tersaring: hanya Aktif dan tidak Cuti. Yang belum terhubung Telegram tampil tetapi tidak bisa dipilih.
export function BookingForm({
  drivers,
  divisions,
  today,
  booking,
  onSaved,
  onCancel,
  onConflict,
}: {
  drivers: AdminDriver[]
  divisions: { id: number; name: string }[]
  today: string
  booking?: AdminBooking
  onSaved: (saved: BookingSaved) => void
  onCancel?: () => void
  // Booking dibatalkan di tempat lain (409): jadwal perlu dimuat ulang agar status Dibatalkan terlihat.
  onConflict?: () => void
}) {
  const idBase = useId()
  const id = (field: keyof BookingFormValues) => `${idBase}-${field}`
  const [original] = useState(() => (booking ? valuesFromBooking(booking) : null))
  const [values, setValues] = useState(() => original ?? emptyBooking(today))
  const [errors, setErrors] = useState<BookingFormErrors>({})
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)
  const [cancelledElsewhere, setCancelledElsewhere] = useState(false)
  const [overlap, setOverlap] = useState<{ key: string; bookings: AdminBooking[] } | null>(null)
  // 409 booking_overlap saat simpan (admin lain lebih dulu menyimpan jadwal yang sama).
  const [saveConflict, setSaveConflict] = useState<{ key: string; message: string; bookings: AdminBooking[] } | null>(null)
  const employees = useResource('booking-employees', fetchEmployees)
  const [options, setOptions] = useState<{ division: string; categories: DestinationOption[]; locations: DestinationOption[] } | null>(null)
  const [optionError, setOptionError] = useState(false)
  const [optionsAttempt, setOptionsAttempt] = useState(0)
  const [newCategory, setNewCategory] = useState('')
  const [newLocation, setNewLocation] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    if (!values.division_id) return
    const controller = new AbortController()
    const division = values.division_id
    Promise.all([fetchDestinationOptions('category', division, controller.signal), fetchDestinationOptions('location', division, controller.signal)]).then(
      ([categories, locations]) => { setOptions({ division, categories: categories.items, locations: locations.items }); setOptionError(false) },
      (error) => { if (!isAbortError(error)) setOptionError(true) },
    )
    return () => controller.abort()
  }, [values.division_id, optionsAttempt])

  const currentOptions = options?.division === values.division_id ? options : null
  const addOption = async (kind: DestinationKind) => {
    const name = (kind === 'category' ? newCategory : newLocation).trim()
    if (!name || !values.division_id || adding) return
    setAdding(true)
    setOptionError(false)
    try {
      const item = await createDestinationOption(kind, values.division_id, name)
      setOptions((previous) => previous?.division === values.division_id
        ? { ...previous, [kind === 'category' ? 'categories' : 'locations']: [...previous[kind === 'category' ? 'categories' : 'locations'], item] }
        : previous)
      if (kind === 'category') { set('category_id', String(item.id)); setNewCategory('') }
      else { setValues((v) => ({ ...v, location_id: String(item.id), destination: item.name })); setNewLocation('') }
    } catch { setOptionError(true) } finally { setAdding(false) }
  }

  const division = divisions.find((d) => String(d.id) === values.division_id)
  const payload = bookingPayload(values)
  const overlapQuery = scheduleComplete(values) && (values.schedule_type === 'full_day' || values.end_time)
    ? { ...overlapParams(values), exclude_booking_id: booking?.id }
    : null
  const overlapKey = overlapQuery ? JSON.stringify(overlapQuery) : null

  useEffect(() => {
    if (!overlapKey) return
    const controller = new AbortController()
    // Jeda singkat agar mengetik jam tidak memicu satu permintaan per tombol.
    const timer = setTimeout(() => {
      checkOverlap(JSON.parse(overlapKey), controller.signal).then(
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
  }, [overlapKey])

  const overlaps = overlap && overlap.key === overlapKey ? overlap.bookings.filter((item) => item.end_at !== null) : []
  // PATCH hanya memeriksa bentrok bila driver atau jadwal berubah (03 API bagian 6).
  const scheduleChanged =
    !original ||
    (['driver_id', 'start_date', 'start_time', 'end_time', 'schedule_type'] as const).some((k) => values[k] !== original[k])
  const conflictOnSave = saveConflict && saveConflict.key === overlapKey ? saveConflict : null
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
    const found = validateBooking(values, today, !original || values.start_date !== original.start_date)
    setErrors(found)
    if (Object.keys(found).length > 0) return focusFirst(found)
    if (saveDisabled) return
    setSaving(true)
    setFailed(false)
    try {
      if (booking && original) {
        const changes = changedBookingFields(values, original)
        if (Object.keys(changes).length === 0) return onCancel?.()
        return onSaved(await updateBooking(booking.id, changes))
      }
      const saved = await createBooking(payload)
      // Driver dan tanggal tetap, isian lain dikosongkan untuk booking berikutnya (S5 Sukses menyimpan).
      setValues({ ...emptyBooking(values.start_date), driver_id: values.driver_id })
      setErrors({})
      onSaved(saved)
    } catch (error) {
      const fieldError = error instanceof ApiError ? serverFieldError(error.code, error.details) : null
      if (error instanceof ApiError && error.code === 'booking_overlap' && overlapQuery && overlapKey) {
        // Server hanya memberi booking_id; jam dan tujuannya diambil ulang lewat overlap-check.
        const found = await checkOverlap(overlapQuery).then((r) => r.bookings, () => [] as AdminBooking[])
        setSaveConflict({ key: overlapKey, message: error.message, bookings: found })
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
    ? 'Konfirmasi Booking'
    : asksConfirm
      ? 'Jadwal diubah, mohon konfirmasi'
      : 'Jadwal diubah'
  const previewExtra = [
    ...(changed.length > 0 ? [`Berubah: ${changed.join(', ')}`] : []),
    ...(asksConfirm ? ['Balas /oke untuk menerima jadwal ini.'] : []),
  ]
  const previewContent = !booking ? [
    `Driver: ${drivers.find((driver) => String(driver.id) === values.driver_id)?.name ?? '-'}`,
    `Hari: ${values.start_date ? formatLongDate(values.start_date) : '-'}`,
    `Jam: ${values.schedule_type === 'full_day' ? WORK_START : values.start_time} sampai ${values.schedule_type === 'full_day' ? WORK_END : ('end_time' in payload && payload.end_time ? payload.end_time : 'selesai')}`,
    `Pemesan: ${values.requester_name.trim()} (${division?.name ?? '-'})`,
    `Tujuan: ${values.destination.trim()}`,
    `Catatan: ${values.notes.trim() || '-'}`,
  ] : previewLines(values, division?.name ?? '')
  // Driver yang belum terhubung Telegram tidak bisa dipesan (422 driver_not_linked), kecuali sebagai driver booking yang sedang diubah.
  const driverOptions: SelectOption[] = drivers.map((d) => ({
    value: String(d.id),
    label: d.name,
    detail: d.vehicle_type,
    disabled: !d.telegram.linked && d.id !== booking?.driver.id,
    badge: d.telegram.linked ? undefined : <span className="field__hint">Belum terhubung</span>,
  }))
  // Booking milik driver yang kemudian Cuti atau nonaktif tetap bisa diubah tanpa mengganti driver.
  if (booking && !drivers.some((d) => d.id === booking.driver.id)) {
    driverOptions.unshift({ value: String(booking.driver.id), label: booking.driver.name, detail: booking.driver.vehicle_type })
  }

  const conflictBanner = conflictOnSave && (
    <Banner tone="danger" title={booking ? 'Perubahan belum tersimpan' : 'Booking belum tersimpan'}>
      <span className="booking-form__overlap">{conflictOnSave.message}</span>
      {conflictOnSave.bookings.map((b) => (
        <span key={b.id} className="booking-form__overlap">{overlapLine(b)}</span>
      ))}
    </Banner>
  )

  const form = (
      <form className="booking-form__fields" onSubmit={submit} noValidate>
        {cancelledElsewhere && (
          <Banner tone="danger" title="Perubahan belum tersimpan">Booking ini sudah dibatalkan, jadi perubahan tidak bisa disimpan.</Banner>
        )}
        {failed &&
          (booking ? (
            <Banner tone="danger" title="Perubahan belum tersimpan">Perubahan belum tersimpan. Isian Anda tetap ada. Coba lagi.</Banner>
          ) : (
            <Banner tone="danger" title="Booking belum tersimpan">Booking belum tersimpan, coba lagi. Isian Anda tetap ada.</Banner>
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
          <SelectField {...customProps('requester_employee_id')} value={values.requester_employee_id}
            options={employees.state.status === 'ready' ? employees.state.data.items.filter((item) => item.is_active).map((item) => ({ value: String(item.id), label: item.display_name })) : []}
            placeholder={employees.state.status === 'error' ? 'Gagal memuat pegawai' : 'Pilih pegawai'}
            onChange={(value) => {
              const employee = employees.state.status === 'ready' ? employees.state.data.items.find((item) => String(item.id) === value) : undefined
              if (employee) setValues((v) => ({ ...v, requester_employee_id: value, requester_name: employee.display_name, division_id: String(employee.division_id), category_id: '', location_id: '', destination: '' }))
            }} />
          {error('requester_employee_id')}
          {employees.state.status === 'error' && <Button onClick={employees.reload}>Coba lagi</Button>}
        </Field>

        <Field label="Divisi" htmlFor={id('division_id')}>
          <input {...fieldProps('division_id')} className="field__input" value={division?.name ?? ''} readOnly />
          {error('division_id')}
        </Field>

        <Field label="Kategori tujuan" htmlFor={id('category_id')}>
          <SelectField {...customProps('category_id')} value={values.category_id} options={(currentOptions?.categories ?? []).map((item) => ({ value: String(item.id), label: item.name }))} placeholder="Pilih kategori" onChange={(value) => set('category_id', value)} />
          {error('category_id')}
          <input className="field__input" aria-label="Kategori tujuan baru" value={newCategory} onChange={(event) => setNewCategory(event.target.value)} maxLength={100} />
          <Button disabled={!currentOptions || !newCategory.trim() || adding} onClick={() => void addOption('category')}>Tambah kategori</Button>
        </Field>
        {optionError && <Banner tone="danger" title="Pilihan tujuan belum bisa diproses" action={<Button onClick={() => setOptionsAttempt((attempt) => attempt + 1)}>Coba lagi</Button>}>Periksa divisi dan coba lagi.</Banner>}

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
          <DateField {...customProps('start_date')} value={values.start_date} today={today} minDate={pastAllowed ? undefined : today} onChange={(v) => set('start_date', v)} />
          {error('start_date')}
        </Field>

        {values.schedule_type === 'full_day' ? (
          <p className="field__hint booking-form__workhours">Jam kerja {workHoursLabel}. Full day memakai jam kerja driver.</p>
        ) : (
          <>
            <div className="field-row">
              <Field label="Jam mulai" htmlFor={id('start_time')}>
                <SelectField
                  {...customProps('start_time')}
                  value={values.start_time}
                  options={timeChoices(START_TIMES, values.start_time).map((t) => ({ value: t, label: t }))}
                  placeholder="Pilih jam"
                  onChange={(v) => set('start_time', v)}
                />
                {error('start_time')}
              </Field>
              <Field label="Jam selesai (opsional)" htmlFor={id('end_time')}>
                <SelectField
                  {...customProps('end_time')}
                  value={values.end_time}
                  options={[{ value: '', label: 'Belum diketahui' }, ...timeChoices(END_TIMES, values.end_time).map((t) => ({ value: t, label: t }))]}
                  placeholder="Belum diketahui"
                  onChange={(v) => set('end_time', v)}
                />
                {error('end_time')}
              </Field>
            </div>
            <p className="field__hint">Kosongkan jam selesai bila belum diketahui. Booking tetap Berjalan sampai driver mengirim Selesai.</p>
          </>
        )}

        <Field label="Tujuan" htmlFor={id('destination')}>
          <SelectField {...customProps('destination')} value={values.location_id} options={(currentOptions?.locations ?? []).map((item) => ({ value: String(item.id), label: item.name }))} placeholder="Pilih tujuan" onChange={(value) => {
            const location = currentOptions?.locations.find((item) => String(item.id) === value)
            if (location) setValues((v) => ({ ...v, location_id: value, destination: location.name }))
          }} />
          {error('destination')}
          <input className="field__input" aria-label="Tujuan baru" value={newLocation} onChange={(event) => setNewLocation(event.target.value)} maxLength={200} />
          <Button disabled={!currentOptions || !newLocation.trim() || adding} onClick={() => void addOption('location')}>Tambah tujuan</Button>
        </Field>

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
          <Banner tone="danger" title="Driver sudah punya booking pada waktu ini.">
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
        <h2 id={`${idBase}-title`} className="panel__title">Booking Baru</h2>
        {form}
      </section>
    )
  }
  return (
    <EditDialog
      title="Ubah Booking"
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
      <h2 className="panel__title">Booking Baru</h2>
      <div className="state-panel state-panel--center state-panel--flat">
        <span className="state-panel__icon"><Icon name="car" size={20} /></span>
        <h3 id="no-driver-title" className="state-panel__title">Belum Ada Driver Aktif</h3>
        <p className="state-panel__body">Tambahkan atau aktifkan driver dulu sebelum membuat booking.</p>
        <Link className="btn btn--primary" to="/admin/driver">Ke Kelola Driver</Link>
      </div>
    </section>
  )
}

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="field">
      <label id={`${htmlFor}-label`} className="field__label" htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  )
}

function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="form-error">
      <Icon name="overdue" size={14} />
      <span>{children}</span>
    </p>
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
