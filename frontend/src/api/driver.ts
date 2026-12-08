import { ApiError } from './client'
import { sessionRequest, setCsrfToken, type SessionRequestOptions } from './session'
import type { DriverProfile } from './types'

export async function fetchDriverMe(signal?: AbortSignal): Promise<DriverProfile> {
  const result = await sessionRequest<{ driver: DriverProfile; csrf_token: string }>('/api/driver/me', { signal, sessionRequired: false })
  if (!result.driver || typeof result.csrf_token !== 'string') throw new ApiError('server', 'Balasan sesi tidak valid.')
  setCsrfToken(result.csrf_token)
  return result.driver
}

export async function logoutDriver(): Promise<void> {
  await sessionRequest('/api/driver/logout', { method: 'POST', sessionRequired: false })
  setCsrfToken(null)
}

export function driverRequest<T>(path: string, options: SessionRequestOptions = {}): Promise<T> {
  return sessionRequest(`/api/driver${path}`, options)
}
