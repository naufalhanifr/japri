import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchAdminMe, loginAdmin, logoutAdmin } from '../api/admin'
import { fetchEmployeeMe, loginEmployee, logoutEmployee, changeEmployeePassword } from '../api/employee'
import { setCsrfToken, setSessionLostHandler } from '../api/session'
import { isAbortError } from '../api/client'
import type { AdminProfile, EmployeeProfile } from '../api/types'

export type AuthState =
  | { status: 'loading' }
  | { status: 'anonymous'; after?: 'logout' | 'expired' }
  | { status: 'admin'; admin: AdminProfile }
  | { status: 'employee'; employee: EmployeeProfile }
  | { status: 'expired' }

interface AuthValue {
  state: AuthState
  login: (email: string, password: string, role?: 'admin' | 'employee') => Promise<void>
  logout: () => Promise<void>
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

  const login = useCallback(async (email: string, password: string, role: 'admin' | 'employee' = 'admin') => {
    if (role === 'employee') setState({ status: 'employee', employee: await loginEmployee(email, password) })
    else setState({ status: 'admin', admin: await loginAdmin(email, password) })
  }, [])

  const logout = useCallback(async () => {
    if (state.status === 'employee') await logoutEmployee()
    else await logoutAdmin()
    setState({ status: 'anonymous', after: 'logout' })
  }, [state.status])

  const changePassword = useCallback(async (current: string, next: string) => {
    await changeEmployeePassword(current, next)
    setState({ status: 'anonymous', after: 'logout' })
  }, [])

  const acknowledgeExpired = useCallback(() => {
    setState((current) => (current.status === 'expired' ? { status: 'anonymous', after: 'expired' } : current))
  }, [])

  const value = useMemo(() => ({ state, login, logout, changePassword, acknowledgeExpired }), [state, login, logout, changePassword, acknowledgeExpired])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
