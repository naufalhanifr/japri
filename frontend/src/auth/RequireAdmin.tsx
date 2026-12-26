import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { roleHome } from '../lib/roleRoutes'
import { useAuth } from './AuthContext'

// Hanya untuk tampilan. Perlindungan sebenarnya ada di server: tiap route /api/admin wajib sesi.
// `anonymousTo`: halaman khusus admin yang tidak perlu dikenali pengunjung (Riwayat) membawa mereka ke sana, bukan ke login.
// Kelola Admin (PRD 17 S8): admin biasa dikembalikan ke beranda. Server tetap menolak 403.
export function RequireSuperadmin({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  if (state.status === 'admin' && !state.mustChangePassword && !state.admin.is_superadmin) return <Navigate to="/" replace />
  return <>{children}</>
}

export function RequireAdmin({ children, anonymousTo }: { children: ReactNode; anonymousTo?: string }) {
  const { state } = useAuth()
  const location = useLocation()

  if (state.status === 'admin') return state.mustChangePassword ? <Navigate to="/ganti-sandi" replace /> : <>{children}</>
  if (state.status === 'anonymous') {
    if (anonymousTo) return <Navigate to={anonymousTo} replace />
    if (state.after === 'logout') return <Navigate to="/" replace />
    const from = location.pathname + location.search
    return <Navigate to="/login" replace state={state.after === 'expired' ? { from, expired: true } : { from }} />
  }
  // Pegawai dan driver dibawa ke beranda perannya, bukan menunggu tanpa akhir (JAPRI-213 F1).
  if (state.status === 'driver' || state.status === 'employee') return <Navigate to={roleHome(state.status)} replace />
  return (
    <main id="main" className="page" tabIndex={-1} aria-busy={state.status === 'loading'}>
      <div className="skeleton skeleton--line" />
    </main>
  )
}
