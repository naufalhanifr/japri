import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { needsPasswordChange, useAuth } from './AuthContext'

// Akun dengan password sementara tidak bisa membuka halaman lain: semua rute ke Ganti Password, termasuk setelah refresh (JAPRI-213 F6).
export function PasswordGate({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  const { pathname } = useLocation()
  if (needsPasswordChange(state) && pathname !== '/ganti-sandi' && !pathname.startsWith('/galat/')) return <Navigate to="/ganti-sandi" replace />
  return <>{children}</>
}
