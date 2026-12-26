import { Navigate } from 'react-router-dom'
import { needsPasswordChange, useAuth } from '../auth/AuthContext'
import { Button } from '../components/Button'
import { PasswordChangeForm } from '../components/PasswordChangeForm'
import { usePageTitle } from '../hooks/usePageTitle'

// Wajib untuk akun dengan password sementara (login pertama, atau setelah diatur ulang). Akun lain boleh membukanya dengan teks netral.
export function ChangePassword() {
  usePageTitle('Ganti Password')
  const { state, logout } = useAuth()
  if (state.status === 'loading') return <main id="main" className="page" aria-busy="true" />
  if (state.status !== 'employee' && state.status !== 'driver' && state.status !== 'admin') return <Navigate to="/login" replace />
  const required = needsPasswordChange(state)

  return (
    <main id="main" className="page page--auth" tabIndex={-1}>
      <div className="auth-card">
        <div>
          <h1 className="auth-card__title">Ganti Password</h1>
          <p className="auth-card__lead">
            {required
              ? 'Password sementara harus diganti sebelum Anda memakai JAPRI. Setelah diganti, login kembali.'
              : 'Ganti password akun Anda. Setelah diganti, login kembali.'}
          </p>
        </div>
        <PasswordChangeForm currentLabel={required ? 'Password Sementara' : 'Password Saat Ini'} />
        <Button onClick={() => void logout()}>Keluar</Button>
      </div>
    </main>
  )
}
