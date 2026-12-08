import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Button } from '../components/Button'
import { PasswordChangeForm } from '../components/PasswordChangeForm'
import { usePageTitle } from '../hooks/usePageTitle'

// Login pertama pegawai, driver, atau admin (atau setelah sandi diatur ulang superadmin): wajib mengganti password sementara.
export function ChangePassword() {
  usePageTitle('Ganti Password')
  const { state, logout } = useAuth()
  if (state.status === 'loading') return <main id="main" className="page" aria-busy="true" />
  // Pegawai dari profilnya; admin hanya bila aksinya ditolak karena sandi sementara.
  if (state.status === 'admin' && !state.mustChangePassword) return <Navigate to="/" replace />
  if (state.status !== 'employee' && state.status !== 'driver' && state.status !== 'admin') return <Navigate to="/login" replace />

  return (
    <main id="main" className="page page--auth" tabIndex={-1}>
      <div className="auth-card">
        <div>
          <h1 className="auth-card__title">Ganti Password</h1>
          <p className="auth-card__lead">Password sementara harus diganti sebelum Anda memakai JAPRI. Setelah diganti, login kembali.</p>
        </div>
        <PasswordChangeForm currentLabel="Password Sementara" />
        <Button onClick={() => void logout()}>Keluar</Button>
      </div>
    </main>
  )
}
