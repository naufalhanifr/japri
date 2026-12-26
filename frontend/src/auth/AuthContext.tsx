import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { changePassword as changeAccountPassword, loginAccount } from '../api/account'
import { fetchAdminMe, logoutAdmin } from '../api/admin'
import { fetchDriverMe, logoutDriver } from '../api/driver'
import { fetchEmployeeMe, logoutEmployee } from '../api/employee'
import { setCsrfToken, setPasswordChangeHandler, setSessionLostHandler } from '../api/session'
import { isAbortError } from '../api/client'
import type { AdminProfile, DriverProfile, EmployeeProfile } from '../api/types'
import type { Role } from '../lib/roleRoutes'

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous'; after?: 'logout' | 'expired' }
  // mustChangePassword: aksi admin ditolak karena sandi sementara; halaman diarahkan ke ganti sandi.
  | { status: 'admin'; admin: AdminProfile; mustChangePassword?: boolean }
  | { status: 'employee'; employee: EmployeeProfile }
  | { status: 'driver'; driver: DriverProfile }
  | { status: 'expired' }

interface AuthValue {
  state: AuthState
  login: (identifier: string, password: string) => Promise<void>
  logout: () => Promise<void>
  // Profil diubah dari halaman Profil: nama di menu profil ikut berganti.
  setProfile: (profile: AdminProfile | EmployeeProfile) => void
  changePassword: (current: string, next: string) => Promise<void>
  acknowledgeExpired: () => void
}

const AuthContext = createContext<AuthValue | null>(null)

// Akun dengan password sementara: semua halaman diarahkan ke ganti password (JAPRI-213 F6).
export function needsPasswordChange(state: AuthState): boolean {
  if (state.status === 'admin') return state.mustChangePassword === true
  if (state.status === 'employee') return state.employee.must_change_password
  if (state.status === 'driver') return state.driver.must_change_password
  return false
}

export function authRole(state: AuthState): Role | null {
  return state.status === 'admin' || state.status === 'employee' || state.status === 'driver' ? state.status : null
}

const adminState = (admin: AdminProfile): AuthState => ({ status: 'admin', admin, mustChangePassword: admin.must_change_password === true })

export function useAuth(): AuthValue {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth harus dipakai di dalam AuthProvider')
  return value
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    fetchAdminMe(controller.signal).then(
      (admin) => setState(adminState(admin)),
      async (error) => {
        if (isAbortError(error)) return
        try { setState({ status: 'employee', employee: await fetchEmployeeMe(controller.signal) }) }
        catch (employeeError) {
          if (isAbortError(employeeError)) return
          try { setState({ status: 'driver', driver: await fetchDriverMe(controller.signal) }) }
          catch (driverError) { if (!isAbortError(driverError)) setState({ status: 'anonymous' }) }
        }
      },
    )
    return () => controller.abort()
  }, [])

  useEffect(() => {
    setSessionLostHandler(() => {
      setCsrfToken(null)
      setState((current) => (current.status === 'admin' || current.status === 'employee' || current.status === 'driver' ? { status: 'expired' } : current))
    })
    return () => setSessionLostHandler(null)
  }, [])

  useEffect(() => {
    setPasswordChangeHandler(() => {
      setState((current) => (current.status === 'admin' ? { ...current, mustChangePassword: true } : current))
    })
    return () => setPasswordChangeHandler(null)
  }, [])

  const login = useCallback(async (identifier: string, password: string) => {
    const result = await loginAccount(identifier, password)
    if (result.role === 'admin') setState(adminState(result.account))
    else if (result.role === 'employee') setState({ status: 'employee', employee: result.account })
    // Balasan login tidak memuat kendaraan; profil lengkap dari /driver/me.
    else setState({ status: 'driver', driver: await fetchDriverMe() })
  }, [])

  const logout = useCallback(async () => {
    if (state.status === 'employee') await logoutEmployee()
    else if (state.status === 'driver') await logoutDriver()
    else await logoutAdmin()
    setState({ status: 'anonymous', after: 'logout' })
  }, [state.status])

  const setProfile = useCallback((profile: AdminProfile | EmployeeProfile) => {
    setState((current) => {
      if (current.status === 'admin') return { status: 'admin', admin: profile as AdminProfile }
      if (current.status === 'employee') return { status: 'employee', employee: profile as EmployeeProfile }
      return current
    })
  }, [])

  const changePassword = useCallback(async (current: string, next: string) => {
    await changeAccountPassword(state.status === 'admin' || state.status === 'driver' ? state.status : 'employee', current, next)
    setState({ status: 'anonymous', after: 'logout' })
  }, [state.status])

  const acknowledgeExpired = useCallback(() => {
    setState((current) => (current.status === 'expired' ? { status: 'anonymous', after: 'expired' } : current))
  }, [])

  const value = useMemo(() => ({ state, login, logout, setProfile, changePassword, acknowledgeExpired }), [state, login, logout, setProfile, changePassword, acknowledgeExpired])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
