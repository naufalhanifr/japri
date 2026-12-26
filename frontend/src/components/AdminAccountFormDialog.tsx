import { useId, useState } from 'react'
import { createAdmin, updateAdmin, type AdminAccount } from '../api/admin'
import { ApiError } from '../api/client'
import { Field, FieldError } from './Fields'
import { FormDialog } from './FormDialog'
import { Switch } from './Switch'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Tambah admin (sandi sementara dikirim ke onSaved sekali) atau ubah admin (hanya field yang berubah dikirim).
export function AdminAccountFormDialog({ admin, onSaved, onCancel }: {
  admin: AdminAccount | null
  onSaved: (temporaryPassword?: string) => void
  onCancel: () => void
}) {
  const base = useId()
  const [name, setName] = useState(admin?.display_name ?? '')
  const [email, setEmail] = useState(admin?.email ?? '')
  const [superadmin, setSuperadmin] = useState(admin?.is_superadmin ?? false)
  const [active, setActive] = useState(admin?.is_active ?? true)
  const [errors, setErrors] = useState<{ name?: string; email?: string }>({})
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    const found: typeof errors = {}
    if (!name.trim()) found.name = 'Isi nama admin.'
    if (!EMAIL.test(email.trim())) found.email = 'Isi email yang benar.'
    setErrors(found)
    setFailure(null)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      if (admin) {
        const changes = {
          ...(name.trim() !== admin.display_name ? { display_name: name.trim() } : {}),
          ...(email.trim() !== admin.email ? { email: email.trim() } : {}),
          ...(superadmin !== admin.is_superadmin ? { is_superadmin: superadmin } : {}),
          ...(active !== admin.is_active ? { is_active: active } : {}),
        }
        if (Object.keys(changes).length > 0) await updateAdmin(admin.id, changes)
        onSaved()
      } else {
        const created = await createAdmin({ email: email.trim(), display_name: name.trim(), is_superadmin: superadmin })
        onSaved(created.temporary_password)
      }
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : null
      if (code === 'email_exists') setErrors({ email: 'Email sudah dipakai admin lain.' })
      else if (code === 'self_deactivate') setFailure('Anda tidak bisa menonaktifkan akun sendiri.')
      else if (code === 'self_demote') setFailure('Anda tidak bisa menurunkan peran akun sendiri.')
      else setFailure('Admin belum tersimpan. Isian Anda tetap ada. Coba lagi.')
      setBusy(false)
    }
  }

  const self = admin?.is_self ?? false
  return (
    <FormDialog title={admin ? 'Ubah Admin' : 'Tambah Admin'} submitLabel="Simpan" busy={busy} failure={failure} onSubmit={() => void submit()} onCancel={onCancel}>
      <Field label="Nama" htmlFor={`${base}-name`}>
        <input id={`${base}-name`} className="field__input" value={name} maxLength={100} aria-invalid={Boolean(errors.name)} onChange={(e) => setName(e.target.value)} />
        {errors.name && <FieldError id={`${base}-name-error`}>{errors.name}</FieldError>}
      </Field>
      <Field label="Email" htmlFor={`${base}-email`}>
        <input id={`${base}-email`} type="email" className="field__input" value={email} autoComplete="off" aria-invalid={Boolean(errors.email)} onChange={(e) => setEmail(e.target.value)} />
        {errors.email && <FieldError id={`${base}-email-error`}>{errors.email}</FieldError>}
      </Field>
      <div className="telegram-card__row">
        <span id={`${base}-super`} className="field__label">Superadmin</span>
        <Switch checked={superadmin} disabled={self} labelId={`${base}-super`} onChange={setSuperadmin} />
      </div>
      <p className="field__hint">Superadmin bisa mengelola admin lain. Admin biasa tidak.</p>
      {admin && (
        <div className="telegram-card__row">
          <span id={`${base}-active`} className="field__label">Aktif</span>
          <Switch checked={active} disabled={self} labelId={`${base}-active`} onChange={setActive} />
        </div>
      )}
      {!admin && <p className="field__hint">Password sementara ditampilkan sekali setelah disimpan. Admin harus menggantinya saat login.</p>}
    </FormDialog>
  )
}
