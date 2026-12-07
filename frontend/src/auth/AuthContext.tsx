import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { changePassword as changeAccountPassword, loginAccount } from '../api/account'
import { fetchAdminMe, logoutAdmin } from '../api/admin'
import { fetchEmployeeMe, logoutEmployee } from '../api/employee'
import { setCsrfToken, setPasswordChangeHandler, setSessionLostHandler } from '../api/session'
import { isAbortError } from '../api/client'
import type { AdminProfile, EmployeeProfile } from '../api/types'

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous'; after?: 'logout' | 'expired' }
  // mustChangePassword: aksi admin ditolak karena sandi sementara; halaman diarahkan ke ganti sandi.
  | { status: 'admin'; admin: AdminProfile; mustChangePassword?: boolean }
  | { status: 'employee'; employee: EmployeeProfile }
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
      (admin) => setState({ status: 'admin', admin }),
      async (error) => {
        if (isAbortError(error)) return
        try { setState({ status: 'employee', employee: await fetchEmployeeMe(controller.signal) }) }
        catch (employeeError) { if (!isAbortError(employeeError)) setState({ status: 'anonymous' }) }
      },
    )
    return () => controller.abort()
  }, [])

  useEffect(() => {
    setSessionLostHandler(() => {
      setCsrfToken(null)
      setState((current) => (current.status === 'admin' || current.status === 'employee' ? { status: 'expired' } : current))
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
    setState(result.role === 'admin' ? { status: 'admin', admin: result.account } : { status: 'employee', employee: result.account })
  }, [])

  const logout = useCallback(async () => {
    if (state.status === 'employee') await logoutEmployee()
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
    await changeAccountPassword(state.status === 'admin' ? 'admin' : 'employee', current, next)
    setState({ status: 'anonymous', after: 'logout' })
  }, [state.status])

  const acknowledgeExpired = useCallback(() => {
    setState((current) => (current.status === 'expired' ? { status: 'anonymous', after: 'expired' } : current))
  }, [])

  const value = useMemo(() => ({ state, login, logout, setProfile, changePassword, acknowledgeExpired }), [state, login, logout, setProfile, changePassword, acknowledgeExpired])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
