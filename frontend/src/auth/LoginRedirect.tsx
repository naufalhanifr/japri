import { Navigate, useLocation } from 'react-router-dom'
import { roleHome } from '../lib/roleRoutes'
import { authRole, type AuthState } from './AuthContext'

// Ke login sambil mengingat halaman yang dituju; setelah login kembali ke sana bila sesuai peran (JAPRI-213 F13).
export function LoginRedirect() {
  const location = useLocation()
  return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
}

// Halaman khusus satu peran: yang belum login ke login, yang berperan lain ke beranda perannya.
export function WrongRole({ state }: { state: AuthState }) {
  const role = authRole(state)
  return role ? <Navigate to={roleHome(role)} replace /> : <LoginRedirect />
}
