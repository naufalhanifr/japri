import { useId, useState } from 'react'
import { createEmployee, resetEmployeePassword, updateEmployee } from '../api/admin'
import { ApiError } from '../api/client'
import type { EmployeeAccount } from '../api/types'
import { NPP_PATTERN } from '../lib/loginForm'
import { Field, FieldError, SelectField } from './Fields'
import { FormDialog } from './FormDialog'
import { PasswordField } from './PasswordField'
import { PASSWORD_MIN, passwordFormatError } from './PasswordChangeForm'

type Division = { id: number; name: string }
type Errors = Partial<Record<'npp' | 'name' | 'division' | 'password', string>>

const GENERAL = 'Perubahan belum tersimpan. Isian Anda tetap ada. Coba lagi.'

function passwordError(value: string): string | undefined {
  if (!value) return 'Password sementara wajib diisi.'
  if (passwordFormatError(value)) return passwordFormatError(value)
  if (value.length < PASSWORD_MIN) return `Password sementara minimal ${PASSWORD_MIN} karakter.`
}

// S15 Dialog tambah dan ubah. Password hanya diisi saat tambah; mengganti password lewat Atur ulang password.
export function EmployeeFormDialog({ employee, divisions, onSaved, onCancel }: {
  employee: EmployeeAccount | null
  divisions: Division[]
  onSaved: (employee: EmployeeAccount, created: boolean) => void
  onCancel: () => void
}) {
  const base = useId()
  const id = (name: string) => `${base}-${name}`
  const [npp, setNpp] = useState(employee?.npp ?? '')
  const [name, setName] = useState(employee?.display_name ?? '')
  const [division, setDivision] = useState(employee ? String(employee.division_id) : '')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const submit = async () => {
    const found: Errors = {}
    if (!NPP_PATTERN.test(npp.trim())) found.npp = 'NPP 3-20 karakter: huruf, angka, titik, atau strip.'
    if (!name.trim()) found.name = 'Nama wajib diisi.'
    if (!division) found.division = 'Pilih divisi.'
    if (!employee) found.password = passwordError(password)
    for (const key of Object.keys(found) as (keyof Errors)[]) if (!found[key]) delete found[key]
    setErrors(found)
    setFailure(null)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      const body = { npp: npp.trim(), display_name: name.trim(), division_id: Number(division) }
      if (employee) onSaved(await updateEmployee(employee.id, body), false)
      else onSaved(await createEmployee({ ...body, temporary_password: password }), true)
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null
      if (code === 'npp_exists') setErrors({ npp: 'NPP sudah dipakai akun lain.' })
      else if (code === 'npp_invalid') setErrors({ npp: 'NPP 3-20 karakter: huruf, angka, titik, atau strip.' })
      else if (code === 'password_invalid') setErrors({ password: `Password sementara minimal ${PASSWORD_MIN} karakter.` })
      else setFailure(employee ? GENERAL : 'Pegawai belum tersimpan, coba lagi. Isian Anda tetap ada.')
      setBusy(false)
    }
  }

  return (
    <FormDialog title={employee ? 'Ubah Pegawai' : 'Tambah Pegawai'} submitLabel={employee ? 'Simpan Perubahan' : 'Simpan Pegawai'} busy={busy} failure={failure} onSubmit={submit} onCancel={onCancel}>
      <Field label="NPP" htmlFor={id('npp')}>
        <input id={id('npp')} className="field__input" value={npp} maxLength={20} autoFocus autoComplete="off" autoCapitalize="characters" aria-invalid={errors.npp ? true : undefined} aria-describedby={errors.npp ? `${id('npp')}-error` : `${id('npp')}-hint`} onChange={(e) => setNpp(e.target.value)} />
        {errors.npp ? <FieldError id={`${id('npp')}-error`}>{errors.npp}</FieldError> : <p id={`${id('npp')}-hint`} className="field__hint">Dipakai untuk login.</p>}
      </Field>
      <Field label="Nama" htmlFor={id('name')}>
        <input id={id('name')} className="field__input" value={name} maxLength={100} autoComplete="off" aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? `${id('name')}-error` : undefined} onChange={(e) => setName(e.target.value)} />
        {errors.name && <FieldError id={`${id('name')}-error`}>{errors.name}</FieldError>}
      </Field>
      <Field label="Divisi" htmlFor={id('division')}>
        <SelectField id={id('division')} labelId={`${id('division')}-label`} invalid={Boolean(errors.division)} describedBy={errors.division ? `${id('division')}-error` : undefined} value={division} options={divisions.map((d) => ({ value: String(d.id), label: d.name }))} placeholder="Pilih Divisi" onChange={setDivision} />
        {errors.division && <FieldError id={`${id('division')}-error`}>{errors.division}</FieldError>}
      </Field>
      {!employee && (
        <Field label="Password Sementara" htmlFor={id('password')}>
          <PasswordField id={id('password')} autoComplete="new-password" invalid={Boolean(errors.password)} describedBy={errors.password ? `${id('password')}-error` : `${id('password')}-hint`} value={password} onChange={setPassword} />
          {errors.password ? <FieldError id={`${id('password')}-error`}>{errors.password}</FieldError> : <p id={`${id('password')}-hint`} className="field__hint">Minimal {PASSWORD_MIN} karakter. Pegawai wajib menggantinya saat login pertama.</p>}
        </Field>
      )}
    </FormDialog>
  )
}

export function ResetPasswordDialog({ employee, onDone, onCancel }: { employee: EmployeeAccount; onDone: () => void; onCancel: () => void }) {
  const base = useId()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | undefined>()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const submit = async () => {
    const found = passwordError(password)
    setError(found)
    setFailure(null)
    if (found) return
    setBusy(true)
    try {
      await resetEmployeePassword(employee.id, password)
      onDone()
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'password_invalid') setError(`Password sementara minimal ${PASSWORD_MIN} karakter.`)
      else setFailure('Password belum diatur ulang. Coba lagi.')
      setBusy(false)
    }
  }

  return (
    <FormDialog title="Atur Ulang Password" submitLabel="Atur Ulang Password" busy={busy} failure={failure} onSubmit={submit} onCancel={onCancel}>
      <Field label="Pegawai" htmlFor={`${base}-who`}>
        <input id={`${base}-who`} className="field__input" value={`${employee.display_name} · ${employee.npp}`} readOnly />
      </Field>
      <Field label="Password Sementara Baru" htmlFor={`${base}-password`}>
        <PasswordField id={`${base}-password`} autoComplete="new-password" invalid={Boolean(error)} describedBy={error ? `${base}-error` : `${base}-hint`} value={password} onChange={setPassword} />
        {error ? <FieldError id={`${base}-error`}>{error}</FieldError> : <p id={`${base}-hint`} className="field__hint">Minimal {PASSWORD_MIN} karakter. Pegawai keluar dari semua perangkat dan wajib menggantinya saat login berikutnya.</p>}
      </Field>
    </FormDialog>
  )
}
