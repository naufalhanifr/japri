import { useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'

export function ChangePassword() {
  const { state, changePassword, logout } = useAuth()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (state.status === 'loading') return <main id="main" className="page" aria-busy="true" />
  if (state.status !== 'employee') return <Navigate to="/login" replace />

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (next !== confirm) { setError('Kata sandi baru tidak sama.'); return }
    setBusy(true); setError('')
    try { await changePassword(current, next) }
    catch { setError('Kata sandi belum diubah. Periksa isian dan coba lagi.') }
    finally { setCurrent(''); setNext(''); setConfirm(''); setBusy(false) }
  }

  return <main id="main" className="page page--auth"><form className="auth-card" onSubmit={submit}>
    <h1 className="auth-card__title">Ganti kata sandi</h1>
    <p className="auth-card__lead">Gunakan sedikitnya 12 karakter. Setelah diganti, masuk kembali.</p>
    {error && <Banner tone="danger" title="Belum berhasil">{error}</Banner>}
    <label className="field">Kata sandi sementara<input className="field__input" type="password" autoComplete="current-password" required value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
    <label className="field">Kata sandi baru<input className="field__input" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={next} onChange={(e) => setNext(e.target.value)} /></label>
    <label className="field">Ulangi kata sandi baru<input className="field__input" type="password" autoComplete="new-password" minLength={12} maxLength={1024} required value={confirm} onChange={(e) => setConfirm(e.target.value)} /></label>
    <Button type="submit" variant="primary" disabled={busy}>Simpan kata sandi</Button>
    <Button disabled={busy} onClick={() => void logout()}>Keluar</Button>
  </form></main>
}
