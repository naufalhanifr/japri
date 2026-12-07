import { useId, useState } from 'react'
import { createHistory, fetchCategories, fetchDivisions, fetchEmployees, updateHistory, type HistoryBody } from '../api/admin'
import { ApiError } from '../api/client'
import type { AdminBooking, AdminDriver } from '../api/types'
import { useResource } from '../hooks/useResource'
import { bookingPayload, changedBookingFields, emptyBooking, END_TIMES, isMultiDay, slotsFor, START_TIMES, validateBooking, valuesFromBooking, withStartDate, type BookingFormErrors, type BookingFormValues } from '../lib/bookingForm'
import { ComboField, DateField, Field, FieldError, SelectField } from './Fields'
import { FormDialog } from './FormDialog'
import { DaySlotFields } from './DaySlotFields'
import { TimeField } from './TimeField'

type Status = 'selesai' | 'dibatalkan'
type Values = BookingFormValues & { status: Status; cancel_reason: string }
type Errors = BookingFormErrors & { cancel_reason?: string }

// Tambah dan ubah perjalanan lampau (R9). Per jam atau Full day, satu atau lintas hari; tanpa pesan Telegram.
export function HistoryFormDialog({ booking, drivers, today, onSaved, onCancel }: {
  booking: AdminBooking | null
  drivers: AdminDriver[]
  today: string
  onSaved: () => void
  onCancel: () => void
}) {
  const base = useId()
  // Pembanding saat ubah: hanya field yang berubah yang dikirim, agar jadwal lama (termasuk segmen) tidak ditulis ulang.
  const [original] = useState(() => (booking ? valuesFromBooking(booking) : null))
  const [values, setValues] = useState<Values>(() => booking
    ? { ...valuesFromBooking(booking), status: booking.status === 'dibatalkan' ? 'dibatalkan' : 'selesai', cancel_reason: booking.cancel_reason ?? '' }
    : { ...emptyBooking(today), status: 'selesai', cancel_reason: '' })
  const [errors, setErrors] = useState<Errors>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const employees = useResource('history-employees', fetchEmployees)
  const divisions = useResource('history-divisions', fetchDivisions)
  const categories = useResource(`history-categories:${values.division_id}`, (signal) =>
    values.division_id ? fetchCategories(Number(values.division_id), signal) : Promise.resolve({ items: [] }))
  const employeeList = employees.state.status === 'ready' ? employees.state.data.items.filter((e) => e.is_active) : []
  const divisionList = divisions.state.status === 'ready' ? divisions.state.data.items : []
  const categoryList = categories.state.status === 'ready' ? categories.state.data.items : []

  const set = <K extends keyof Values>(field: K, value: Values[K]) => setValues((c) => ({ ...c, [field]: value }))
  const id = (name: string) => `${base}-${name}`
  const err = (name: keyof Errors) => errors[name] && <FieldError id={`${id(name)}-error`}>{errors[name]}</FieldError>

  const submit = async () => {
    // Riwayat boleh tanggal lampau, jadi cek mulai-lewat dimatikan; tanggal selesai tidak boleh melewati hari ini.
    const found: Errors = validateBooking(values, today, false)
    // Riwayat selesai wajib punya jam selesai di tiap hari; dibatalkan boleh kosong (PRD 18 T3).
    const finished = values.status === 'selesai'
    if (finished && values.schedule_type === 'per_jam' && !isMultiDay(values) && !values.end_time && !found.end_time) found.end_time = 'Isi jam selesai.'
    if (finished && isMultiDay(values) && !found.day_slots && slotsFor(values).some((slot) => !slot.end_time)) found.day_slots = 'Isi jam selesai untuk setiap hari.'
    if (values.end_date > today) found.end_date = 'Riwayat hanya untuk perjalanan yang sudah lewat.'
    if (values.cancel_reason.length > 200) found.cancel_reason = 'Alasan maksimal 200 karakter.'
    setErrors(found)
    setFailure(null)
    if (Object.keys(found).length > 0) return

    // Tambah: bookingPayload membuang jam untuk Full day, jadi tidak ada start_time/end_time yang terkirim (422 bila null).
    const status = values.status
    const cancel_reason = status === 'dibatalkan' && values.cancel_reason.trim() ? values.cancel_reason.trim() : null
    const schedule = booking && original ? changedBookingFields(values, original) : bookingPayload(values)
    const body: Partial<HistoryBody> = { ...schedule, status, cancel_reason }
    setBusy(true)
    try {
      if (booking) await updateHistory(booking.id, body)
      else await createHistory(body as HistoryBody)
      onSaved()
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'end_in_future') setErrors({ end_date: 'Tanggal selesai belum boleh di masa depan. Riwayat hanya untuk perjalanan yang sudah lewat.' })
      else setFailure('Riwayat belum tersimpan. Isian Anda tetap ada. Coba lagi.')
      setBusy(false)
    }
  }

  return (
    <FormDialog title={booking ? 'Ubah Perjalanan' : 'Tambah Perjalanan Lampau'} submitLabel="Simpan riwayat" busy={busy} failure={failure} onSubmit={() => void submit()} onCancel={onCancel}>
      <Field label="Driver" htmlFor={id('driver_id')}>
        <SelectField id={id('driver_id')} labelId={`${id('driver_id')}-label`} invalid={Boolean(errors.driver_id)} value={values.driver_id} placeholder="Pilih driver"
          options={drivers.map((d) => ({ value: String(d.id), label: d.name }))} onChange={(v) => set('driver_id', v)} />
        {err('driver_id')}
      </Field>

      <Field label="Pemesan" htmlFor={id('requester_employee_id')}>
        <ComboField id={id('requester_employee_id')} labelId={`${id('requester_employee_id')}-label`} invalid={Boolean(errors.requester_employee_id)} value={values.requester_employee_id}
          placeholder="Cari nama, NPP, atau divisi" emptyText="Pegawai tidak ditemukan."
          options={employeeList.map((e) => {
            const div = divisionList.find((d) => d.id === e.division_id)?.name ?? ''
            return { value: String(e.id), label: `${e.display_name} - ${div}`, search: `${e.npp} ${div}` }
          })}
          onChange={(value) => {
            const employee = employeeList.find((e) => String(e.id) === value)
            if (employee) setValues((c) => ({ ...c, requester_employee_id: value, requester_name: employee.display_name, division_id: String(employee.division_id), category_id: '' }))
          }} />
        {err('requester_employee_id')}
      </Field>

      <Field label="Kategori tujuan" htmlFor={id('category_id')}>
        <SelectField id={id('category_id')} labelId={`${id('category_id')}-label`} invalid={Boolean(errors.category_id)} value={values.category_id} placeholder="Pilih kategori"
          options={categoryList.map((c) => ({ value: String(c.id), label: c.name }))} onChange={(v) => set('category_id', v)} />
        {err('category_id')}
      </Field>

      <Field label="Lokasi tujuan" htmlFor={id('destination')}>
        <input id={id('destination')} className="field__input" value={values.destination} maxLength={200} onChange={(e) => set('destination', e.target.value)} />
        {err('destination')}
      </Field>

      <fieldset className="choice-cards booking-form__type">
        <legend className="field__label">Tipe jadwal</legend>
        {(['per_jam', 'full_day'] as const).map((type) => (
          <label key={type} className={values.schedule_type === type ? 'is-selected' : ''}>
            <input type="radio" name={`${base}-type`} checked={values.schedule_type === type} onChange={() => set('schedule_type', type)} />
            {type === 'per_jam' ? 'Per jam' : 'Full day'}
          </label>
        ))}
      </fieldset>

      <fieldset className="choice-cards">
        <legend className="field__label">Status</legend>
        {(['selesai', 'dibatalkan'] as const).map((status) => (
          <label key={status} className={values.status === status ? 'is-selected' : ''}>
            <input type="radio" name={`${base}-status`} checked={values.status === status} onChange={() => set('status', status)} />
            {status === 'selesai' ? 'Selesai' : 'Dibatalkan'}
          </label>
        ))}
      </fieldset>
      {values.status === 'dibatalkan' && (
        <Field label="Alasan batal (opsional)" htmlFor={id('cancel_reason')}>
          <input id={id('cancel_reason')} className="field__input" value={values.cancel_reason} maxLength={200} onChange={(e) => set('cancel_reason', e.target.value)} />
          {err('cancel_reason')}
        </Field>
      )}

      <Field label="Tanggal mulai" htmlFor={id('start_date')}>
        <DateField id={id('start_date')} labelId={`${id('start_date')}-label`} invalid={Boolean(errors.start_date)} value={values.start_date} today={today}
          onChange={(v) => setValues((c) => withStartDate(c, v))} />
        {err('start_date')}
      </Field>

      <Field label="Tanggal selesai" htmlFor={id('end_date')}>
        <DateField id={id('end_date')} labelId={`${id('end_date')}-label`} invalid={Boolean(errors.end_date)} value={values.end_date} today={today} minDate={values.start_date || today}
          onChange={(v) => set('end_date', v)} />
        {err('end_date')}
      </Field>

      {values.schedule_type === 'per_jam' && isMultiDay(values) ? (
        <DaySlotFields
          idBase={id('day')}
          slots={slotsFor(values)}
          error={errors.day_slots}
          onChange={(date, field, value) => set('day_slots', slotsFor(values).map((slot) => (slot.date === date ? { ...slot, [field]: value } : slot)))}
        />
      ) : values.schedule_type === 'per_jam' ? (
        <div className="field-row">
          <Field label="Jam mulai" htmlFor={id('start_time')}>
            <TimeField id={id('start_time')} value={values.start_time} choices={START_TIMES} placeholder="Ketik atau pilih jam"
              invalid={Boolean(errors.start_time)} describedBy={errors.start_time ? `${id('start_time')}-error` : undefined} onChange={(v) => set('start_time', v)} />
            {err('start_time')}
          </Field>
          <Field label="Jam selesai" htmlFor={id('end_time')}>
            <TimeField id={id('end_time')} value={values.end_time} choices={END_TIMES} placeholder="Sampai Selesai" open midnight
              invalid={Boolean(errors.end_time)} describedBy={errors.end_time ? `${id('end_time')}-error` : undefined} onChange={(v) => set('end_time', v)} />
            {err('end_time')}
          </Field>
        </div>
      ) : (
        <p className="field__hint">Full day memakai jam kerja hari pertama dan hari terakhir.</p>
      )}
      <p className="field__hint">Riwayat tidak mengirim pesan Telegram ke driver atau grup.</p>
    </FormDialog>
  )
}
