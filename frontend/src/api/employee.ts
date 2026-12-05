import { ApiError } from './client'
import { sessionRequest, setCsrfToken, type SessionRequestOptions } from './session'
import type { EmployeeProfile } from './types'

interface EmployeeSessionBody { employee: EmployeeProfile; csrf_token: string }

export async function loginEmployee(email: string, password: string): Promise<EmployeeProfile> {
  const result = await sessionRequest<EmployeeSessionBody>('/api/employee/login', { method: 'POST', body: { email, password }, sessionRequired: false })
  setCsrfToken(result.csrf_token)
  return result.employee
}

export async function fetchEmployeeMe(signal: AbortSignal): Promise<EmployeeProfile> {
  const result = await sessionRequest<EmployeeSessionBody>('/api/employee/me', { signal, sessionRequired: false })
  if (!result.employee || typeof result.csrf_token !== 'string') throw new ApiError('server', 'Balasan sesi tidak valid.')
  setCsrfToken(result.csrf_token)
  return result.employee
}

export async function logoutEmployee(): Promise<void> {
  await sessionRequest('/api/employee/logout', { method: 'POST', sessionRequired: false })
  setCsrfToken(null)
}

export async function changeEmployeePassword(currentPassword: string, newPassword: string): Promise<void> {
  await sessionRequest('/api/employee/change-password', { method: 'POST', body: { current_password: currentPassword, new_password: newPassword } })
  setCsrfToken(null)
}

export function employeeRequest<T>(path: string, options: SessionRequestOptions = {}): Promise<T> {
  return sessionRequest(`/api/employee${path}`, options)
}
