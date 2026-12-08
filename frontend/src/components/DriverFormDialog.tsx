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
import { PASSWORD_MIN } from './PasswordChangeForm'
import { PasswordField } from './PasswordField'
import { NPP_PATTERN } from '../lib/loginForm'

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
  // NPP dan sandi sementara hanya ditulis; server tidak pernah mengembalikannya (PRD 19 U1).
  const [npp, setNpp] = useState('')
  const [password, setPassword] = useState('')
  const [loginErrors, setLoginErrors] = useState<{ npp?: string; password?: string }>({})
  const hasLogin = driver?.has_login === true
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
    const trimmedNpp = npp.trim()
    const foundLogin: typeof loginErrors = {}
    if (trimmedNpp && !NPP_PATTERN.test(trimmedNpp)) foundLogin.npp = 'NPP 3-20 karakter: huruf, angka, titik, atau strip.'
    else if (!trimmedNpp && password && !hasLogin) foundLogin.npp = 'Isi NPP untuk membuat akun login.'
    if (password && password.length < PASSWORD_MIN) foundLogin.password = `Password sementara minimal ${PASSWORD_MIN} karakter.`
    else if (!password && trimmedNpp && !hasLogin) foundLogin.password = 'Isi password sementara untuk membuat akun login.'
    setLoginErrors(foundLogin)
    if (Object.keys(found).length > 0) return focusFirst(found)
    if (foundLogin.npp) return document.getElementById(`${idBase}-npp`)?.focus()
    if (foundLogin.password) return document.getElementById(`${idBase}-password`)?.focus()
    const login = { ...(trimmedNpp ? { npp: trimmedNpp } : {}), ...(password ? { temporary_password: password } : {}) }

    setSaving(true)
    setFailed(false)
    try {
      if (driver) {
        const changes: Parameters<typeof updateAdminDriver>[1] = changedFields(values, driver)
        if (earliestStart !== (driver.earliest_start_time ?? '')) changes.earliest_start_time = earliestStart || null
        Object.assign(changes, login)
        onSaved(Object.keys(changes).length > 0 ? await updateAdminDriver(driver.id, changes) : driver, false)
      } else {
        const { command_alias, ...rest } = values
        const trimmed = Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, v.trim()])) as typeof rest
        // Kode saran tidak dikirim: server membuat kode yang sama, dan tetap unik bila driver lain baru ditambahkan.
        const body = aliasTouched && command_alias ? { ...trimmed, command_alias } : trimmed
        onSaved(await createAdminDriver({ ...body, ...login, ...(earliestStart ? { earliest_start_time: earliestStart } : {}) }), true)
      }
    } catch (error) {
      const fieldError = error instanceof ApiError ? serverFieldError(error.code, values.command_alias) : null
      const code = error instanceof ApiError ? error.code : null
      if (code === 'npp_exists') setLoginErrors({ npp: 'NPP sudah dipakai akun lain.' })
      else if (code === 'npp_invalid') setLoginErrors({ npp: 'NPP 3-20 karakter: huruf, angka, titik, atau strip.' })
      else if (code === 'password_invalid') setLoginErrors({ password: `Password sementara minimal ${PASSWORD_MIN} karakter.` })
      else if (code === 'driver_login_incomplete') setLoginErrors({ npp: 'Isi NPP dan password sementara untuk membuat akun login.' })
      else if (fieldError) {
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
          <Banner tone="danger" title={editing ? 'Perubahan Belum Tersimpan' : 'Driver Belum Tersimpan'}>
            {editing ? 'Perubahan belum tersimpan. Isian Anda tetap ada. Coba lagi.' : 'Driver belum tersimpan, coba lagi. Isian Anda tetap ada.'}
          </Banner>
        )}

        <div className="field">
          <label className="field__label" htmlFor={id('name')}>Nama Driver</label>
          <input
            id={id('name')}
            className="field__input"
            value={values.name}
            maxLength={100}
            placeholder="Nama Lengkap Driver"
            autoComplete="off"
            autoFocus
            onChange={(e) => set('name', e.target.value)}
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy('name')}
          />
          {errors.name && <FieldError id={`${id('name')}-error`}>{errors.name}</FieldError>}
        </div>

        <div className="field">
          <label className="field__label" htmlFor={id('command_alias')}>Kode Perintah Grup Telegram</label>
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
          <label className="field__label" htmlFor={id('phone')}>Nomor Kontak</label>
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
              {editing ? 'Kosongkan jika nomor tidak diubah.' : 'Dipakai untuk tombol Chat Driver.'}
            </p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor={`${idBase}-earliest`}>Jam Mulai Dapat Dipesan</label>
          <input id={`${idBase}-earliest`} className="field__input" type="time" value={earliestStart} onChange={(event) => setEarliestStart(event.target.value)} />
        </div>

        <div className="field">
          <label className="field__label" htmlFor={id('vehicle_type')}>Jenis Kendaraan</label>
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
          <label className="field__label" htmlFor={id('vehicle_plate')}>Plat Nomor</label>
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

        <div className="field">
          <label className="field__label" htmlFor={`${idBase}-npp`}>NPP</label>
          <input id={`${idBase}-npp`} className="field__input" value={npp} maxLength={20} autoComplete="off" autoCapitalize="characters"
            aria-invalid={loginErrors.npp ? true : undefined} aria-describedby={loginErrors.npp ? `${idBase}-npp-error` : `${idBase}-npp-hint`} onChange={(e) => setNpp(e.target.value)} />
          {loginErrors.npp ? <FieldError id={`${idBase}-npp-error`}>{loginErrors.npp}</FieldError> : (
            <p id={`${idBase}-npp-hint`} className="field__hint">
              {hasLogin ? 'Akun login sudah ada. Isi hanya bila NPP diganti.' : 'Untuk login driver. Kosongkan bila driver belum perlu akun.'}
            </p>
          )}
        </div>

        <div className="field">
          <label className="field__label" htmlFor={`${idBase}-password`}>Password Sementara</label>
          <PasswordField id={`${idBase}-password`} value={password} autoComplete="new-password" invalid={Boolean(loginErrors.password)}
            describedBy={loginErrors.password ? `${idBase}-password-error` : `${idBase}-password-hint`} onChange={setPassword} />
          {loginErrors.password ? <FieldError id={`${idBase}-password-error`}>{loginErrors.password}</FieldError> : (
            <p id={`${idBase}-password-hint`} className="field__hint">
              {hasLogin ? 'Isi hanya bila password diatur ulang.' : 'Driver wajib menggantinya saat pertama login.'}
            </p>
          )}
        </div>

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
              'Simpan Perubahan'
            ) : (
              'Simpan Driver'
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
