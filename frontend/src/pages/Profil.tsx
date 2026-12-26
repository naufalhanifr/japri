import { useId, useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { updateAdminProfile, updateEmployeeProfile } from '../api/account'
import { ApiError } from '../api/client'
import { employeeRequest } from '../api/employee'
import type { AdminProfile, DriverProfile, EmployeeProfile } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { LoginRedirect } from '../auth/LoginRedirect'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { Field, FieldError } from '../components/Fields'
import { GrabContactForm } from '../components/GrabContactForm'
import { PasswordChangeForm } from '../components/PasswordChangeForm'
import { TelegramCard } from '../components/TelegramCard'
import { useToast } from '../components/Toast'
import { useResource } from '../hooks/useResource'
import { useFocusInvalid } from '../hooks/useFocusInvalid'
import { usePageTitle } from '../hooks/usePageTitle'
import { NPP_PATTERN } from '../lib/loginForm'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/

export function Profil() {
  usePageTitle('Profil')
  const { state } = useAuth()
  if (state.status === 'loading') return <main id="main" className="page" aria-busy="true"><div className="skeleton skeleton--line" /></main>
  if (state.status === 'anonymous') return <LoginRedirect />
  if (state.status === 'expired') return <Navigate to="/login" replace />
  if (state.status === 'employee' && state.employee.must_change_password) return <Navigate to="/ganti-sandi" replace />
  if (state.status === 'driver' && state.driver.must_change_password) return <Navigate to="/ganti-sandi" replace />
  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__titles">
        <h1 className="page__title">Profil</h1>
        <p className="page__lead">{state.status === 'driver' ? 'Data akun Anda. Hanya password yang bisa diganti.' : 'Data akun Anda. Password tidak pernah ditampilkan.'}</p>
      </div>
      <div className="profile-grid">
        <section className="panel" aria-labelledby="profil-data">
          <h2 id="profil-data" className="panel__title">Data Diri</h2>
          {state.status === 'admin' ? <AdminData profile={state.admin} /> : state.status === 'driver' ? <DriverData profile={state.driver} /> : <EmployeeData profile={state.employee} />}
        </section>
        <section className="panel" aria-labelledby="profil-sandi">
          <div className="panel__titles">
            <h2 id="profil-sandi" className="panel__title">Ganti Password</h2>
            <p className="field__hint">Setelah diganti, Anda perlu login ulang.</p>
          </div>
          <PasswordChangeForm />
        </section>
        {state.status === 'admin' && (
          <section className="panel" aria-labelledby="profil-telegram">
            <h2 id="profil-telegram" className="panel__title">Telegram</h2>
            <TelegramCard />
          </section>
        )}
        {state.status === 'admin' && (
          <section className="panel" aria-labelledby="profil-grab">
            <h2 id="profil-grab" className="panel__title">Kontak Grab Bisnis</h2>
            <GrabContactForm />
          </section>
        )}
      </div>
    </main>
  )
}

type Errors = Partial<Record<'name' | 'login', string>>

// Hanya field yang berubah yang dikirim; server menolak NPP atau email yang sudah dipakai (409).
function useProfileSave<T>(save: (changes: Record<string, string>) => Promise<T>, onSaved: (profile: T) => void) {
  const toast = useToast()
  const [errors, setErrors] = useState<Errors>({})
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async (changes: Record<string, string>, found: Errors, conflictCode: string, conflictText: string) => {
    setErrors(found)
    setFailed(false)
    toast.clear()
    if (Object.keys(found).length > 0) return
    if (Object.keys(changes).length === 0) return toast('Tidak ada perubahan.')
    setBusy(true)
    try {
      onSaved(await save(changes))
      toast('Profil disimpan')
    } catch (error) {
      if (error instanceof ApiError && error.code === conflictCode) setErrors({ login: conflictText })
      else if (error instanceof ApiError && error.kind === 'validation') setErrors({ login: error.message })
      else setFailed(true)
    } finally {
      setBusy(false)
    }
  }
  return { errors, failed, busy, run }
}

function AdminData({ profile }: { profile: AdminProfile }) {
  const { setProfile } = useAuth()
  const base = useId()
  const [name, setName] = useState(profile.display_name)
  const [email, setEmail] = useState(profile.email)
  const form = useProfileSave(updateAdminProfile, setProfile)
  const formRef = useFocusInvalid(form.errors)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found: Errors = {}
    if (!name.trim()) found.name = 'Nama wajib diisi.'
    if (!EMAIL_PATTERN.test(email.trim())) found.login = 'Format email tidak valid. Contoh: nama@contoh.id'
    const changes: Record<string, string> = {}
    if (name.trim() !== profile.display_name) changes.display_name = name.trim()
    if (email.trim() !== profile.email) changes.email = email.trim()
    void form.run(changes, found, 'email_exists', 'Email sudah dipakai akun lain.')
  }
  return (
    <form ref={formRef} className="profile-form" onSubmit={submit} noValidate>
      {form.failed && <Banner tone="danger" title="Profil Belum Tersimpan">Profil belum tersimpan. Coba lagi.</Banner>}
      <Field label="Nama" htmlFor={`${base}-name`}>
        <input id={`${base}-name`} className="field__input" value={name} maxLength={100} aria-invalid={form.errors.name ? true : undefined} onChange={(e) => setName(e.target.value)} />
        {form.errors.name && <FieldError id={`${base}-name-error`}>{form.errors.name}</FieldError>}
      </Field>
      <Field label="Email" htmlFor={`${base}-login`}>
        <input id={`${base}-login`} type="email" className="field__input" value={email} maxLength={254} aria-invalid={form.errors.login ? true : undefined} aria-describedby={form.errors.login ? undefined : `${base}-login-hint`} onChange={(e) => setEmail(e.target.value)} />
        {form.errors.login ? <FieldError id={`${base}-login-error`}>{form.errors.login}</FieldError> : <p id={`${base}-login-hint`} className="field__hint">Dipakai untuk login.</p>}
      </Field>
      <Button type="submit" variant="primary" disabled={form.busy} aria-busy={form.busy}>Simpan Perubahan</Button>
    </form>
  )
}

// Data driver hanya dibaca; NPP dan nomor telepon tidak ditampilkan (PRD 19 U1).
function DriverData({ profile }: { profile: DriverProfile }) {
  const base = useId()
  const rows = [['Nama', profile.display_name], ['Kendaraan', profile.vehicle_type], ['Plat Nomor', profile.vehicle_plate]]
  return (
    <div className="profile-form">
      {rows.map(([label, value]) => (
        <Field key={label} label={label} htmlFor={`${base}-${label}`}>
          <input id={`${base}-${label}`} className="field__input" value={value} disabled />
        </Field>
      ))}
    </div>
  )
}

function EmployeeData({ profile }: { profile: EmployeeProfile }) {
  const { setProfile } = useAuth()
  const base = useId()
  const division = useResource('profile-division', (signal) => employeeRequest<{ items: { id: number; name: string }[] }>('/divisions', { signal }))
  const [name, setName] = useState(profile.display_name)
  const [npp, setNpp] = useState(profile.npp)
  const form = useProfileSave(updateEmployeeProfile, setProfile)
  const formRef = useFocusInvalid(form.errors)
  const divisionName = division.state.status === 'ready' ? division.state.data.items.find((d) => d.id === profile.division_id)?.name ?? '-' : 'Memuat...'
  const submit = (event: FormEvent) => {
    event.preventDefault()
    const found: Errors = {}
    if (!name.trim()) found.name = 'Nama wajib diisi.'
    if (!NPP_PATTERN.test(npp.trim())) found.login = 'NPP 3-20 karakter: huruf, angka, titik, atau strip.'
    const changes: Record<string, string> = {}
    if (name.trim() !== profile.display_name) changes.display_name = name.trim()
    if (npp.trim().toUpperCase() !== profile.npp.toUpperCase()) changes.npp = npp.trim()
    void form.run(changes, found, 'npp_exists', 'NPP sudah dipakai akun lain.')
  }
  return (
    <form ref={formRef} className="profile-form" onSubmit={submit} noValidate>
      {form.failed && <Banner tone="danger" title="Profil Belum Tersimpan">Profil belum tersimpan. Coba lagi.</Banner>}
      <Field label="Nama" htmlFor={`${base}-name`}>
        <input id={`${base}-name`} className="field__input" value={name} maxLength={100} aria-invalid={form.errors.name ? true : undefined} onChange={(e) => setName(e.target.value)} />
        {form.errors.name && <FieldError id={`${base}-name-error`}>{form.errors.name}</FieldError>}
      </Field>
      <Field label="Divisi" htmlFor={`${base}-division`}>
        <input id={`${base}-division`} className="field__input" value={divisionName} readOnly aria-describedby={`${base}-division-hint`} />
        <p id={`${base}-division-hint`} className="field__hint">Divisi diatur admin. Hubungi admin untuk mengubahnya.</p>
      </Field>
      <Field label="NPP" htmlFor={`${base}-login`}>
        <input id={`${base}-login`} className="field__input" value={npp} maxLength={20} autoCapitalize="characters" aria-invalid={form.errors.login ? true : undefined} aria-describedby={form.errors.login ? undefined : `${base}-login-hint`} onChange={(e) => setNpp(e.target.value)} />
        {form.errors.login ? <FieldError id={`${base}-login-error`}>{form.errors.login}</FieldError> : <p id={`${base}-login-hint`} className="field__hint">Dipakai untuk login.</p>}
      </Field>
      <Button type="submit" variant="primary" disabled={form.busy} aria-busy={form.busy}>Simpan Perubahan</Button>
    </form>
  )
}
