import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { createAdminDriver, updateAdminDriver } from '../api/admin'
import { ApiError } from '../api/client'
import type { AdminDriver } from '../api/types'
import {
  aliasFromName,
  changedFields,
  duplicatePlateOwner,
  serverFieldError,
  validateDriver,
  type DriverFormErrors,
  type DriverFormValues,
} from '../lib/driverForm'
import { Banner } from './Banner'
import { Button } from './Button'
import { Icon } from './Icon'

const EMPTY: DriverFormValues = { name: '', command_alias: '', phone: '', vehicle_type: '', vehicle_plate: '' }
const FIELD_ORDER: (keyof DriverFormValues)[] = ['name', 'command_alias', 'phone', 'vehicle_type', 'vehicle_plate']

// S9: tambah driver bila `driver` null, ubah bila ada. `drivers` dipakai untuk peringatan plat sama sebelum simpan.
export function DriverFormDialog({
  driver,
  drivers,
  onSaved,
  onCancel,
}: {
  driver: AdminDriver | null
  drivers: AdminDriver[]
  onSaved: (saved: AdminDriver, created: boolean) => void
  onCancel: () => void
}) {
  const editing = driver !== null
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const idBase = useId()
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))
  const [values, setValues] = useState<DriverFormValues>(() =>
    driver
      ? { name: driver.name, command_alias: driver.command_alias, phone: '', vehicle_type: driver.vehicle_type, vehicle_plate: driver.vehicle_plate }
      : EMPTY,
  )
  const [aliasTouched, setAliasTouched] = useState(editing)
  const [earliestStart, setEarliestStart] = useState(driver?.earliest_start_time ?? '')
  const [errors, setErrors] = useState<DriverFormErrors>({})
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    return () => opener?.focus()
  }, [opener])

  const id = (field: keyof DriverFormValues) => `${idBase}-${field}`
  const takenAliases = drivers.map((d) => d.command_alias)
  // Seperti server: saat mengubah, plat hanya diperiksa bila berubah.
  const plateChanged = !driver || values.vehicle_plate.trim().toUpperCase() !== driver.vehicle_plate
  const plateOwner = plateChanged ? duplicatePlateOwner(values.vehicle_plate, drivers, driver?.id ?? null) : null

  const set = (field: keyof DriverFormValues, value: string) =>
    setValues((current) => {
      const next = { ...current, [field]: value }
      if (field === 'name' && !aliasTouched) next.command_alias = value.trim() ? aliasFromName(value, takenAliases) : ''
      return next
    })

  const focusFirst = (found: DriverFormErrors) => {
    const first = FIELD_ORDER.find((field) => found[field])
    if (first) document.getElementById(id(first))?.focus()
  }

  const cancel = () => {
    if (!saving) onCancel()
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    const found = validateDriver(values, editing)
    setErrors(found)
    if (Object.keys(found).length > 0) return focusFirst(found)

    setSaving(true)
    setFailed(false)
    try {
      if (driver) {
        const changes: Parameters<typeof updateAdminDriver>[1] = changedFields(values, driver)
        if (earliestStart !== (driver.earliest_start_time ?? '')) changes.earliest_start_time = earliestStart || null
        onSaved(Object.keys(changes).length > 0 ? await updateAdminDriver(driver.id, changes) : driver, false)
      } else {
        const { command_alias, ...rest } = values
        const trimmed = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.trim()])) as typeof rest
        // Kode saran tidak dikirim: server membuat kode yang sama, dan tetap unik bila driver lain baru ditambahkan.
        const body = aliasTouched && command_alias ? { ...trimmed, command_alias } : trimmed
        onSaved(await createAdminDriver({ ...body, ...(earliestStart ? { earliest_start_time: earliestStart } : {}) }), true)
      }
    } catch (error) {
      const fieldError = error instanceof ApiError ? serverFieldError(error.code, values.command_alias) : null
      if (fieldError) {
        setErrors(fieldError)
        focusFirst(fieldError)
      } else {
        setFailed(true)
      }
    } finally {
      setSaving(false)
    }
  }

  const describedBy = (field: keyof DriverFormValues, hint?: boolean) =>
    [errors[field] ? `${id(field)}-error` : hint ? `${id(field)}-hint` : null].filter(Boolean).join(' ') || undefined

  return (
    <dialog
      ref={ref}
      className="detail confirm-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <form className="detail__inner driver-form" onSubmit={submit} noValidate>
        <div className="session-dialog__head">
          <h2 id={titleId} className="detail__title">{editing ? 'Ubah Driver' : 'Tambah Driver'}</h2>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={cancel} disabled={saving}>
            <Icon name="close" size={16} />
          </button>
        </div>

        {failed && (
          <Banner tone="danger" title={editing ? 'Perubahan belum tersimpan' : 'Driver belum tersimpan'}>
            {editing ? 'Perubahan belum tersimpan. Isian Anda tetap ada. Coba lagi.' : 'Driver belum tersimpan, coba lagi. Isian Anda tetap ada.'}
          </Banner>
        )}

        <div className="field">
          <label className="field__label" htmlFor={id('name')}>Nama driver</label>
          <input
            id={id('name')}
            className="field__input"
            value={values.name}
            maxLength={100}
            placeholder="Nama lengkap driver"
            autoComplete="off"
            autoFocus
            onChange={(e) => set('name', e.target.value)}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy('name')}
          />
          {errors.name && <FieldError id={`${id('name')}-error`}>{errors.name}</FieldError>}
        </div>

        <div className="field">
          <label className="field__label" htmlFor={id('command_alias')}>Kode perintah grup Telegram</label>
          <div className="field__affix">
            <span aria-hidden="true">/</span>
            <input
              id={id('command_alias')}
              className="field__input"
              value={values.command_alias}
              maxLength={32}
              placeholder="budi"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => {
                setAliasTouched(true)
                set('command_alias', e.target.value)
              }}
              aria-invalid={errors.command_alias ? true : undefined}
              aria-describedby={describedBy('command_alias', true)}
            />
          </div>
          {errors.command_alias ? (
            <FieldError id={`${id('command_alias')}-error`}>{errors.command_alias}</FieldError>
          ) : (
            <p id={`${id('command_alias')}-hint`} className="field__hint">
              Huruf kecil, angka, dan garis bawah. Terisi otomatis dari nama, boleh diubah.
              {editing && ' Mengubah kode membuat perintah lama di grup tidak dikenal lagi.'}
            </p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor={id('phone')}>Nomor kontak</label>
          <input
            id={id('phone')}
            className="field__input"
            type="tel"
            inputMode="tel"
            value={values.phone}
            maxLength={40}
            placeholder="0812 0000 0000"
            autoComplete="off"
            onChange={(e) => set('phone', e.target.value)}
            aria-invalid={errors.phone ? true : undefined}
            aria-describedby={describedBy('phone', true)}
          />
          {errors.phone ? (
            <FieldError id={`${id('phone')}-error`}>{errors.phone}</FieldError>
          ) : (
            <p id={`${id('phone')}-hint`} className="field__hint">
              {editing ? 'Kosongkan jika nomor tidak diubah. Nomor tidak ditampilkan lagi.' : 'Nomor tidak ditampilkan. Dipakai untuk tombol Chat Driver.'}
            </p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor={`${idBase}-earliest`}>Jam mulai dapat dibooking</label>
          <input id={`${idBase}-earliest`} className="field__input" type="time" value={earliestStart} onChange={(event) => setEarliestStart(event.target.value)} />
        </div>

        <div className="field">
          <label className="field__label" htmlFor={id('vehicle_type')}>Jenis kendaraan</label>
          <input
            id={id('vehicle_type')}
            className="field__input"
            value={values.vehicle_type}
            maxLength={50}
            placeholder="Contoh: Toyota Innova"
            onChange={(e) => set('vehicle_type', e.target.value)}
            aria-invalid={errors.vehicle_type ? true : undefined}
            aria-describedby={describedBy('vehicle_type')}
          />
          {errors.vehicle_type && <FieldError id={`${id('vehicle_type')}-error`}>{errors.vehicle_type}</FieldError>}
        </div>

        <div className="field">
          <label className="field__label" htmlFor={id('vehicle_plate')}>Plat nomor</label>
          <input
            id={id('vehicle_plate')}
            className="field__input"
            value={values.vehicle_plate}
            maxLength={15}
            placeholder="B 0000 XXX"
            autoCapitalize="characters"
            autoComplete="off"
            onChange={(e) => set('vehicle_plate', e.target.value)}
            aria-invalid={errors.vehicle_plate ? true : undefined}
            aria-describedby={describedBy('vehicle_plate')}
          />
          {errors.vehicle_plate && <FieldError id={`${id('vehicle_plate')}-error`}>{errors.vehicle_plate}</FieldError>}
        </div>

        {plateOwner && !errors.vehicle_plate && (
          <Banner tone="warning" title="Plat nomor sama" role="status">
            Plat nomor sama dengan {plateOwner.name}. Driver tetap bisa disimpan. Pastikan ini bukan salah ketik.
          </Banner>
        )}

        {editing && (
          <p className="field__hint">Mengubah data tidak memutus tautan Telegram. Perubahan masuk catatan audit dengan nama admin.</p>
        )}

        <div className="detail__actions confirm-dialog__actions">
          <Button onClick={cancel} disabled={saving}>Batal</Button>
          <Button type="submit" variant="primary" disabled={saving} aria-busy={saving}>
            {saving ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Menyimpan...
              </>
            ) : editing ? (
              'Simpan perubahan'
            ) : (
              'Simpan driver'
            )}
          </Button>
        </div>
      </form>
    </dialog>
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
