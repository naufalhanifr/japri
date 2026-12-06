import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { ApiError } from '../api/client'
import { useAuth } from '../auth/AuthContext'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { FieldError } from '../components/Fields'
import { PasswordField } from '../components/PasswordField'
import { usePageTitle } from '../hooks/usePageTitle'
import { safeReturnPath, validateLogin, waitLabel, type LoginErrors } from '../lib/loginForm'

type Failure =
  | { kind: 'invalid' }
  | { kind: 'rate_limited'; until: number | null }
  | { kind: 'failed' }

export function Masuk() {
  usePageTitle('Login')
  const { state, login } = useAuth()
  const location = useLocation()
  const locationState = (location.state ?? {}) as { from?: unknown; expired?: unknown }
  const returnTo = safeReturnPath(locationState.from)
  // Hasil tautan /booking dari Telegram: BE mengalihkan ke /login?tautan=kedaluwarsa|terpakai.
  const tautanParam = new URLSearchParams(location.search).get('tautan')
  const tautan = tautanParam === 'kedaluwarsa' || tautanParam === 'terpakai' ? tautanParam : null

  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [errors, setErrors] = useState<LoginErrors>({})
  const [failure, setFailure] = useState<Failure | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const identifierRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const ids = { identifier: useId(), password: useId() }

  useEffect(() => {
    identifierRef.current?.focus()
  }, [])

  const waitUntil = failure?.kind === 'rate_limited' ? failure.until : null
  const waitSeconds = waitUntil === null ? 0 : Math.max(0, Math.ceil((waitUntil - now) / 1000))
  const locked = waitUntil !== null && waitSeconds > 0

  useEffect(() => {
    if (!locked) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [locked])

  if (state.status === 'admin') return <Navigate to={returnTo} replace />
  if (state.status === 'employee') return <Navigate to={state.employee.must_change_password ? '/ganti-sandi' : '/pegawai/booking'} replace />

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting || locked) return
    const found = validateLogin(identifier, password)
    setErrors(found)
    if (found.identifier || found.password) {
      const target = found.identifier ? identifierRef : passwordRef
      target.current?.focus()
      return
    }
    setFailure(null)
    setSubmitting(true)
    try {
      await login(identifier.trim(), password)
    } catch (error) {
      setPassword('')
      const at = Date.now()
      setNow(at)
      if (error instanceof ApiError && error.kind === 'rate_limited') {
        setFailure({ kind: 'rate_limited', until: error.retryAfterMs === null ? null : at + error.retryAfterMs })
      } else if (error instanceof ApiError && error.code === 'invalid_credentials') {
        setFailure({ kind: 'invalid' })
        passwordRef.current?.focus()
      } else {
        setFailure({ kind: 'failed' })
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main id="main" className="page page--auth" tabIndex={-1}>
      <form className="auth-card" onSubmit={onSubmit} noValidate>
        <div>
          <h1 className="auth-card__title">Login</h1>
          <p className="auth-card__lead">Masuk menggunakan akun Anda.</p>
        </div>

        {tautan && (
          <Banner tone="warning" icon="scheduled" title={tautan === 'terpakai' ? 'Tautan Sudah Dipakai' : 'Tautan Kedaluwarsa'}>
            {tautan === 'terpakai' ? 'Tautan dari Telegram hanya bisa dipakai sekali.' : 'Tautan dari Telegram berlaku 5 menit.'} Kirim /booking ke bot lagi untuk tautan baru, atau login di sini.
          </Banner>
        )}
        {locationState.expired === true && !failure && (
          <Banner tone="warning" icon="scheduled" title="Sesi berakhir">
            Sesi berakhir, silakan login lagi. Isian yang belum disimpan tidak ikut tersimpan.
          </Banner>
        )}
        {failure?.kind === 'invalid' && (
          <Banner tone="danger" title="Login gagal">NPP, email, atau password salah. Periksa isian Anda, lalu coba lagi.</Banner>
        )}
        {failure?.kind === 'rate_limited' && (
          <Banner tone="danger" title="Terlalu banyak percobaan">
            {waitUntil === null || waitSeconds > 0
              ? `Terlalu banyak percobaan. Coba lagi dalam ${waitUntil === null ? 'beberapa menit' : waitLabel(waitSeconds)}.`
              : 'Anda bisa mencoba login lagi.'}
          </Banner>
        )}
        {failure?.kind === 'failed' && (
          <Banner tone="danger" icon="offline" title="Login belum bisa diproses">Login belum bisa diproses. Periksa koneksi, lalu coba lagi.</Banner>
        )}

        <div className="field">
          <label className="field__label" htmlFor={ids.identifier}>NPP</label>
          <input
            ref={identifierRef}
            id={ids.identifier}
            name="identifier"
            type="text"
            className="field__input"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            aria-invalid={errors.identifier ? true : undefined}
            aria-describedby={errors.identifier ? `${ids.identifier}-error` : undefined}
          />
          {errors.identifier && <FieldError id={`${ids.identifier}-error`}>{errors.identifier}</FieldError>}
        </div>

        <div className="field">
          <label className="field__label" htmlFor={ids.password}>Password</label>
          <PasswordField
            inputRef={passwordRef}
            id={ids.password}
            autoComplete="current-password"
            value={password}
            onChange={setPassword}
            invalid={Boolean(errors.password)}
            describedBy={errors.password ? `${ids.password}-error` : undefined}
          />
          {errors.password && <FieldError id={`${ids.password}-error`}>{errors.password}</FieldError>}
        </div>

        <Button type="submit" variant="primary" className="btn--full" disabled={submitting || locked} aria-busy={submitting}>
          {submitting ? (
            <>
              <span className="spinner" aria-hidden="true" />
              Memproses...
            </>
          ) : (
            'Login'
          )}
        </Button>
        <Link to="/" className="text-link auth-card__back">Kembali ke Dashboard</Link>
      </form>
    </main>
  )
}
