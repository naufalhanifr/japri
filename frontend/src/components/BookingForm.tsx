import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { checkOverlap, createBooking, updateBooking, type BookingSaved } from '../api/admin'
import { ApiError, isAbortError } from '../api/client'
import type { AdminBooking, AdminDriver } from '../api/types'
import { overlapLine } from '../lib/bookings'
import {
  bookingPayload,
  changedBookingFields,
  changeLabels,
  emptyBooking,
  NOTES_MAX,
  previewLines,
  scheduleComplete,
  shortDay,
  validateBooking,
  valuesFromBooking,
  type BookingFormErrors,
  type BookingFormValues,
} from '../lib/bookingForm'
import { Banner } from './Banner'
import { DateField, SelectField, TimeField } from './Fields'
import { StatusBadge } from './StatusBadge'
import { Button } from './Button'
import { Icon } from './Icon'

const FIELD_ORDER: (keyof BookingFormValues)[] = [
  'driver_id', 'requester_name', 'division_id', 'start_date', 'end_date', 'start_time', 'end_time', 'destination', 'notes',
]

// Galat 422 server yang punya tempat di isian. Selain ini tampil sebagai banner gagal simpan.
function serverFieldError(code: string | null): BookingFormErrors | null {
  if (code === 'booking_in_past') return { start_date: 'Booking tidak bisa untuk tanggal yang sudah lewat.' }
  if (code === 'driver_on_leave') return { driver_id: 'Driver sedang Cuti. Pilih driver lain.' }
  if (code === 'driver_inactive' || code === 'driver_not_found') return { driver_id: 'Driver tidak aktif. Pilih driver lain.' }
  if (code === 'division_invalid') return { division_id: 'Pilih divisi.' }
  return null
}

// S5 Booking baru, atau S6 Ubah booking di dalam dialog bila `booking` diisi.
// `drivers` sudah tersaring: hanya Aktif dan tidak Cuti.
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

  const driver = drivers.find((d) => String(d.id) === values.driver_id) ?? null
  const division = divisions.find((d) => String(d.id) === values.division_id)
  const payload = bookingPayload(values)
  const overlapKey = scheduleComplete(values)
    ? [payload.driver_id, payload.start_date, payload.end_date, payload.start_time, payload.end_time].join('|')
    : null

  useEffect(() => {
    if (!overlapKey) return
    const [driver_id, start_date, end_date, start_time, end_time] = overlapKey.split('|')
    const controller = new AbortController()
    // Jeda singkat agar mengetik jam tidak memicu satu permintaan per tombol.
    const timer = setTimeout(() => {
      checkOverlap(
        { driver_id: Number(driver_id), start_date, end_date, start_time, end_time, exclude_booking_id: booking?.id },
        controller.signal,
      ).then(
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
  }, [overlapKey, booking?.id])

  const overlaps = overlap && overlap.key === overlapKey ? overlap.bookings : []
  // PATCH hanya memeriksa bentrok bila driver atau jadwal berubah (03 API bagian 6).
  const scheduleChanged =
    !original ||
    (['driver_id', 'start_date', 'end_date', 'start_time', 'end_time', 'multi_day'] as const).some((k) => values[k] !== original[k])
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
      const fieldError = error instanceof ApiError ? serverFieldError(error.code) : null
      if (error instanceof ApiError && error.code === 'booking_overlap' && overlapKey) {
        // Server hanya memberi booking_id; jam dan tujuannya diambil ulang lewat overlap-check.
        const { driver_id, start_date, end_date, start_time, end_time } = payload
        const query = { driver_id, start_date, end_date, start_time, end_time, exclude_booking_id: booking?.id }
        const found = await checkOverlap(query).then((r) => r.bookings, () => [] as AdminBooking[])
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

  // Untuk SelectField, DateField, dan TimeField: label dihubungkan lewat aria-labelledby.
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
  const doneUpdated = booking?.status === 'selesai' && !driverChanged
  const changed = original && !driverChanged ? changeLabels(changedBookingFields(values, original)) : []
  const previewTitle = !booking || driverChanged ? 'Jadwal baru' : doneUpdated ? 'Booking selesai diperbarui' : 'Jadwal diubah'
  const previewExtra = [...(changed.length > 0 ? [`Berubah: ${changed.join(', ')}`] : []), ...(doneUpdated ? ['Booking ini sudah berstatus Selesai.'] : [])]
  const driverOptions = drivers.map((d) => ({
    value: String(d.id),
    label: d.name,
    detail: d.vehicle_type,
    badge: d.telegram.linked ? undefined : <StatusBadge kind="belum_terhubung" />,
  }))
  // Booking milik driver yang kemudian Cuti atau nonaktif tetap bisa diubah tanpa mengganti driver.
  if (booking && !drivers.some((d) => d.id === booking.driver.id)) {
    driverOptions.unshift({ value: String(booking.driver.id), label: booking.driver.name, detail: booking.driver.vehicle_type, badge: undefined })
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
        {booking?.status === 'selesai' && (
          <Banner tone="info" title="Booking ini sudah Selesai">Booking ini sudah Selesai. Perubahan tetap dikirim ke driver.</Banner>
        )}

        <Field label="Driver" htmlFor={id('driver_id')}>
          <SelectField
            {...customProps('driver_id')}
            value={values.driver_id}
            options={driverOptions}
            placeholder="Pilih driver"
            footer="Hanya driver Aktif dan tidak Cuti."
            onChange={(v) => set('driver_id', v)}
          />
          {error('driver_id')}
        </Field>

        {driver && !driver.telegram.linked && (
          <Banner tone="warning" title="Driver belum terhubung ke Telegram">
            Driver belum menekan Start, pesan tidak terkirim. Booking tetap tersimpan. Minta driver membuka bot dan menekan
            Start, lalu cek di log pesan.
          </Banner>
        )}

        <Field label="Pemesan" htmlFor={id('requester_name')}>
          <input
            {...fieldProps('requester_name')}
            className="field__input"
            value={values.requester_name}
            maxLength={100}
            placeholder="Nama pemesan"
            onChange={(e) => set('requester_name', e.target.value)}
          />
          {error('requester_name')}
        </Field>

        <Field label="Divisi" htmlFor={id('division_id')}>
          <SelectField
            {...customProps('division_id')}
            value={values.division_id}
            options={divisions.map((d) => ({ value: String(d.id), label: d.name }))}
            placeholder="Pilih divisi"
            onChange={(v) => set('division_id', v)}
          />
          {error('division_id')}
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

        <label className="checkbox">
          <input type="checkbox" checked={values.multi_day} onChange={(e) => set('multi_day', e.target.checked)} />
          Booking beberapa hari
        </label>

        {(() => {
          const startDate = (
            <Field label={values.multi_day ? 'Tanggal mulai' : 'Tanggal'} htmlFor={id('start_date')}>
              <DateField {...customProps('start_date')} value={values.start_date} today={today} minDate={pastAllowed ? undefined : today} onChange={(v) => set('start_date', v)} />
              {error('start_date')}
            </Field>
          )
          const startTime = (
            <Field label="Jam mulai" htmlFor={id('start_time')}>
              <TimeField {...customProps('start_time')} value={values.start_time} onChange={(v) => set('start_time', v)} />
              {error('start_time')}
            </Field>
          )
          const endTime = (
            <Field label="Jam selesai" htmlFor={id('end_time')}>
              <TimeField {...customProps('end_time')} value={values.end_time} onChange={(v) => set('end_time', v)} />
              {error('end_time')}
            </Field>
          )
          // Satu hari: Tanggal penuh lalu dua jam sebaris. Beberapa hari: mulai dan selesai masing-masing sebaris (S5 E9).
          return values.multi_day ? (
            <>
              <div className="field-row">{startDate}{startTime}</div>
              <div className="field-row">
                <Field label="Tanggal selesai" htmlFor={id('end_date')}>
                  <DateField {...customProps('end_date')} value={values.end_date} today={today} minDate={values.start_date || today} onChange={(v) => set('end_date', v)} />
                  {error('end_date')}
                </Field>
                {endTime}
              </div>
            </>
          ) : (
            <>
              {startDate}
              <div className="field-row">{startTime}{endTime}</div>
            </>
          )
        })()}

        <Field label="Tujuan" htmlFor={id('destination')}>
          <input
            {...fieldProps('destination')}
            className="field__input"
            value={values.destination}
            maxLength={200}
            placeholder="Contoh: Bandara Halim"
            onChange={(e) => set('destination', e.target.value)}
          />
          {error('destination')}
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
              {[...previewLines(values, division?.name ?? ''), ...previewExtra].map((line) => <p key={line}>{line}</p>)}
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
        <h2 id={`${idBase}-title`} className="panel__title">Booking baru</h2>
        {form}
      </section>
    )
  }
  return (
    <EditDialog
      title="Ubah booking"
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
      <h2 className="panel__title">Booking baru</h2>
      <div className="state-panel state-panel--center state-panel--flat">
        <span className="state-panel__icon"><Icon name="car" size={20} /></span>
        <h3 id="no-driver-title" className="state-panel__title">Belum ada driver aktif</h3>
        <p className="state-panel__body">Tambahkan atau aktifkan driver dulu sebelum membuat booking.</p>
        <Link className="btn btn--primary" to="/admin/driver">Ke Kelola driver</Link>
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
