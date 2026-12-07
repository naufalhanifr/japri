import { useId, useState } from 'react'
import { createHistory, fetchCategories, fetchDivisions, fetchEmployees, updateHistory, type HistoryBody } from '../api/admin'
import { ApiError } from '../api/client'
import type { AdminBooking, AdminDriver } from '../api/types'
import { useResource } from '../hooks/useResource'
import { bookingPayload, emptyBooking, END_TIMES, START_TIMES, valuesFromBooking, type BookingFormErrors, type BookingFormValues } from '../lib/bookingForm'
import { ComboField, DateField, Field, FieldError, SelectField } from './Fields'
import { FormDialog } from './FormDialog'

type Status = 'selesai' | 'dibatalkan'
type Values = BookingFormValues & { status: Status; cancel_reason: string }

// Tambah dan ubah perjalanan lampau (R9): satu hari, jam mulai dan selesai wajib, tanpa pesan Telegram.
export function HistoryFormDialog({ booking, drivers, today, onSaved, onCancel }: {
  booking: AdminBooking | null
  drivers: AdminDriver[]
  today: string
  onSaved: () => void
  onCancel: () => void
}) {
  const base = useId()
  const [values, setValues] = useState<Values>(() => booking
    ? { ...valuesFromBooking(booking), status: booking.status === 'dibatalkan' ? 'dibatalkan' : 'selesai', cancel_reason: booking.cancel_reason ?? '' }
    : { ...emptyBooking(today), status: 'selesai', cancel_reason: '' })
  const [errors, setErrors] = useState<BookingFormErrors & { status?: string; cancel_reason?: string }>({})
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
  const err = (name: keyof Values) => errors[name] && <FieldError id={`${id(name)}-error`}>{errors[name]}</FieldError>

  const submit = async () => {
    const found: typeof errors = {}
    if (!values.driver_id) found.driver_id = 'Pilih driver.'
    if (!values.requester_employee_id) found.requester_employee_id = 'Pilih pemesan.'
    if (!values.category_id) found.category_id = 'Pilih kategori tujuan.'
    if (!values.destination.trim()) found.destination = 'Lokasi tujuan wajib diisi.'
    if (!values.start_date) found.start_date = 'Pilih tanggal.'
    else if (values.start_date > today) found.start_date = 'Riwayat hanya untuk perjalanan yang sudah lewat.'
    if (!values.start_time) found.start_time = 'Pilih jam mulai.'
    if (!values.end_time) found.end_time = 'Pilih jam selesai.'
    else if (values.start_time && values.end_time <= values.start_time) found.end_time = 'Jam selesai harus setelah jam mulai.'
    if (values.cancel_reason.length > 200) found.cancel_reason = 'Alasan maksimal 200 karakter.'
    setErrors(found)
    setFailure(null)
    if (Object.keys(found).length > 0) return

    // Satu hari: tanggal selesai sama dengan tanggal mulai.
    const payload = bookingPayload({ ...values, schedule_type: 'per_jam', end_date: values.start_date })
    const body: HistoryBody = {
      ...payload,
      status: values.status,
      cancel_reason: values.status === 'dibatalkan' && values.cancel_reason.trim() ? values.cancel_reason.trim() : null,
    }
    setBusy(true)
    try {
      if (booking) await updateHistory(booking.id, body)
      else await createHistory(body)
      onSaved()
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'end_in_future') setErrors({ end_time: 'Jam selesai belum boleh di masa depan. Riwayat hanya untuk perjalanan yang sudah lewat.' })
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

      <Field label="Tanggal" htmlFor={id('start_date')}>
        <DateField id={id('start_date')} labelId={`${id('start_date')}-label`} invalid={Boolean(errors.start_date)} value={values.start_date} today={today} onChange={(v) => set('start_date', v)} />
        {err('start_date')}
      </Field>

      <div className="field-row">
        <Field label="Jam mulai" htmlFor={id('start_time')}>
          <SelectField id={id('start_time')} labelId={`${id('start_time')}-label`} invalid={Boolean(errors.start_time)} value={values.start_time} placeholder="Pilih jam"
            options={START_TIMES.map((t) => ({ value: t, label: t }))} onChange={(v) => set('start_time', v)} />
          {err('start_time')}
        </Field>
        <Field label="Jam selesai" htmlFor={id('end_time')}>
          <SelectField id={id('end_time')} labelId={`${id('end_time')}-label`} invalid={Boolean(errors.end_time)} value={values.end_time} placeholder="Pilih jam"
            options={END_TIMES.map((t) => ({ value: t, label: t }))} onChange={(v) => set('end_time', v)} />
          {err('end_time')}
        </Field>
      </div>
      <p className="field__hint">Riwayat tidak mengirim pesan Telegram ke driver atau grup.</p>
    </FormDialog>
  )
}
