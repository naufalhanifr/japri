import { Navigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Button } from '../components/Button'
import { PasswordChangeForm } from '../components/PasswordChangeForm'
import { usePageTitle } from '../hooks/usePageTitle'

// Login pertama pegawai (atau setelah admin mengatur ulang sandi): wajib mengganti password sementara.
export function ChangePassword() {
  usePageTitle('Ganti Password')
  const { state, logout } = useAuth()
  if (state.status === 'loading') return <main id="main" className="page" aria-busy="true" />
  if (state.status !== 'employee') return <Navigate to="/login" replace />

  return (
    <main id="main" className="page page--auth" tabIndex={-1}>
      <div className="auth-card">
        <div>
          <h1 className="auth-card__title">Ganti password</h1>
          <p className="auth-card__lead">Password sementara harus diganti sebelum Anda memakai JAPRI. Setelah diganti, login kembali.</p>
        </div>
        <PasswordChangeForm currentLabel="Password sementara" />
        <Button onClick={() => void logout()}>Keluar</Button>
      </div>
    </main>
  )
}
