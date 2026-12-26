import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { AuthProvider } from './auth/AuthContext'
import { PasswordGate } from './auth/PasswordGate'
import { RequireAdmin, RequireSuperadmin } from './auth/RequireAdmin'
import { ErrorBoundary } from './components/ErrorBoundary'
import { AppShell } from './components/AppShell'
import { SessionExpiredDialog } from './components/SessionExpiredDialog'
import { ToastProvider } from './components/Toast'
import { AdminBookings } from './pages/AdminBookings'
import { AdminCategories } from './pages/AdminCategories'
import { AdminDivisions } from './pages/AdminDivisions'
import { AdminAdmins } from './pages/AdminAdmins'
import { AdminDrivers } from './pages/AdminDrivers'
import { AdminEmployees } from './pages/AdminEmployees'
import { ChangePassword } from './pages/ChangePassword'
import { EmployeeBookings } from './pages/EmployeeBookings'
import { Dashboard } from './pages/Dashboard'
import { DriverBookings } from './pages/DriverBookings'
import { ErrorRoute, ErrorView } from './pages/ErrorRoute'
import { Masuk } from './pages/Masuk'
import { Profil } from './pages/Profil'
import { Riwayat } from './pages/Riwayat'

export function App() {
  const { pathname } = useLocation()
  return (
    <ToastProvider>
      <AuthProvider>
        <a className="skip-link" href="#main">Lewati ke Konten</a>
        <AppShell>
        <ErrorBoundary key={pathname}>
          <PasswordGate>
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/riwayat" element={<RequireAdmin anonymousTo="/"><Riwayat /></RequireAdmin>} />
            <Route path="/login" element={<Masuk />} />
            <Route path="/ganti-sandi" element={<ChangePassword />} />
            <Route path="/profil" element={<Profil />} />
            <Route path="/pegawai/booking" element={<EmployeeBookings />} />
            <Route path="/pegawai/riwayat" element={<EmployeeBookings history />} />
            <Route path="/driver/pesanan" element={<DriverBookings />} />
            <Route path="/masuk" element={<LegacyLoginRedirect />} />
            <Route path="/admin/booking" element={<RequireAdmin><AdminBookings /></RequireAdmin>} />
            <Route path="/admin/driver" element={<RequireAdmin><AdminDrivers /></RequireAdmin>} />
            <Route path="/admin/kategori" element={<RequireAdmin><AdminCategories /></RequireAdmin>} />
            <Route path="/admin/divisi" element={<RequireAdmin><AdminDivisions /></RequireAdmin>} />
            <Route path="/admin/admin" element={<RequireAdmin><RequireSuperadmin><AdminAdmins /></RequireSuperadmin></RequireAdmin>} />
            <Route path="/admin/pegawai" element={<RequireAdmin><AdminEmployees /></RequireAdmin>} />
            <Route path="/galat/:kode" element={<ErrorRoute />} />
            <Route path="*" element={<ErrorView kind="not_found" />} />
          </Routes>
          </PasswordGate>
        </ErrorBoundary>
        </AppShell>
        <SessionExpiredDialog />
      </AuthProvider>
    </ToastProvider>
  )
}

// Tautan lama /masuk tetap jalan: query, hash, dan state ikut ke /login.
function LegacyLoginRedirect() {
  const { search, hash, state } = useLocation()
  return <Navigate to={{ pathname: '/login', search, hash }} replace state={state} />
}
