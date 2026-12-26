import { useId, useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { useFocusInvalid } from '../hooks/useFocusInvalid'
import { Banner } from './Banner'
import { Button } from './Button'
import { Field, FieldError } from './Fields'
import { PasswordField } from './PasswordField'
import { useToast } from './Toast'

export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 1024

// Batas panjang dicek di sini, bukan lewat maxLength, agar isian tidak terpotong diam-diam. Aturan sama dengan server.
export function passwordFormatError(value: string): string | undefined {
  if (value.length > PASSWORD_MAX) return `Password paling banyak ${PASSWORD_MAX} karakter.`
  if (value && !value.trim()) return 'Password tidak boleh hanya berisi spasi.'
}

type Errors = Partial<Record<'current' | 'next' | 'confirm', string>>

// Server mencabut semua sesi setelah sandi diganti, jadi sesudah berhasil pengguna login ulang (BE 03, change-password).
export function PasswordChangeForm({ currentLabel = 'Password Saat Ini' }: { currentLabel?: string }) {
  // Kalimat pesan memakai huruf kecil untuk label, kecuali huruf pertama.
  const sentenceLabel = currentLabel.charAt(0) + currentLabel.slice(1).toLowerCase()
  const { changePassword } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const base = useId()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const id = (name: string) => `${base}-${name}`
  const formRef = useFocusInvalid(errors)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const found: Errors = {}
    if (!current) found.current = `${sentenceLabel} wajib diisi.`
    if (passwordFormatError(next)) found.next = passwordFormatError(next)
    else if (next.length < PASSWORD_MIN) found.next = `Password baru minimal ${PASSWORD_MIN} karakter.`
    if (confirm !== next) found.confirm = 'Konfirmasi tidak sama dengan password baru.'
    setErrors(found)
    setFailed(false)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      await changePassword(current, next)
      toast('Password diganti. Silakan login dengan password baru.')
      navigate('/login', { replace: true })
    } catch (error) {
      const code = error instanceof ApiError ? error.code : null
      if (code === 'invalid_credentials') setErrors({ current: `${sentenceLabel} salah.` })
      else if (code === 'password_unchanged') setErrors({ next: 'Password baru harus berbeda dari yang lama.' })
      else if (code === 'password_invalid') setErrors({ next: `Password baru belum memenuhi syarat. Minimal ${PASSWORD_MIN} karakter.` })
      else setFailed(true)
      setBusy(false)
    }
  }

  const props = (name: 'current' | 'next' | 'confirm', hint?: string) => ({
    id: id(name),
    invalid: Boolean(errors[name]),
    describedBy: errors[name] ? `${id(name)}-error` : hint,
  })

  return (
    <form ref={formRef} className="profile-form" onSubmit={submit} noValidate>
      {failed && <Banner tone="danger" title="Password Belum Diganti">Password belum diganti. Periksa koneksi, lalu coba lagi.</Banner>}
      <Field label={currentLabel} htmlFor={id('current')}>
        <PasswordField {...props('current')} autoComplete="current-password" value={current} onChange={setCurrent} />
        {errors.current && <FieldError id={`${id('current')}-error`}>{errors.current}</FieldError>}
      </Field>
      <Field label="Password Baru" htmlFor={id('next')}>
        <PasswordField {...props('next', `${id('next')}-hint`)} autoComplete="new-password" value={next} onChange={setNext} />
        {errors.next ? <FieldError id={`${id('next')}-error`}>{errors.next}</FieldError> : <p id={`${id('next')}-hint`} className="field__hint">Minimal {PASSWORD_MIN} karakter.</p>}
      </Field>
      <Field label="Konfirmasi Password Baru" htmlFor={id('confirm')}>
        <PasswordField {...props('confirm')} autoComplete="new-password" value={confirm} onChange={setConfirm} />
        {errors.confirm && <FieldError id={`${id('confirm')}-error`}>{errors.confirm}</FieldError>}
      </Field>
      <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>
        {busy ? <><span className="spinner" aria-hidden="true" />Memproses...</> : 'Ganti Password'}
      </Button>
    </form>
  )
}
