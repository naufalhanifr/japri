import { ApiError, requestJson } from './client'

export interface SessionRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
  params?: Record<string, string>
  body?: unknown
  signal?: AbortSignal
  // false untuk panggilan yang 401-nya bukan tanda sesi habis (login, cek sesi awal, keluar).
  sessionRequired?: boolean
}

let csrfToken: string | null = null
let onSessionLost: (() => void) | null = null

export function setCsrfToken(token: string | null) {
  csrfToken = token
}

export function getCsrfToken() {
  return csrfToken
}

export function setSessionLostHandler(handler: (() => void) | null) {
  onSessionLost = handler
}

export async function sessionRequest<T>(path: string, options: SessionRequestOptions = {}): Promise<T> {
  const { method = 'GET', params, body, signal, sessionRequired = true } = options
  const headers: Record<string, string> = {}
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken
  try {
    return await requestJson<T>(path, { method, params, body, signal, headers })
  } catch (error) {
    // invalid_credentials: sandi saat ini salah di form ganti sandi, bukan sesi yang habis.
    if (sessionRequired && error instanceof ApiError && error.kind === 'unauthenticated' && error.code !== 'invalid_credentials') onSessionLost?.()
    throw error
  }
}
