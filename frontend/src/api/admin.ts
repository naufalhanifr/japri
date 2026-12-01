import { ApiError, requestJson } from './client'
import type { AdminBooking, AdminBookingsPage, AdminDriver, AdminDriversData, AdminProfile, TelegramMessagesPage } from './types'

interface AdminSessionBody {
  admin: AdminProfile
  csrf_token: string
}

interface AdminRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH'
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

export function setSessionLostHandler(handler: (() => void) | null) {
  onSessionLost = handler
}

// Klien bersama untuk semua route admin: cookie sesi, token CSRF di POST/PATCH, dan 401 -> S12.
export async function adminRequest<T>(path: string, options: AdminRequestOptions = {}): Promise<T> {
  const { method = 'GET', params, body, signal, sessionRequired = true } = options
  const headers: Record<string, string> = {}
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken
  try {
    return await requestJson<T>(path, { method, params, body, signal, headers })
  } catch (error) {
    if (sessionRequired && error instanceof ApiError && error.kind === 'unauthenticated') onSessionLost?.()
    throw error
  }
}

export async function loginAdmin(email: string, password: string): Promise<AdminProfile> {
  const result = await adminRequest<AdminSessionBody>('/api/admin/login', {
    method: 'POST',
    body: { email, password },
    sessionRequired: false,
  })
  setCsrfToken(result.csrf_token)
  return result.admin
}

export async function fetchAdminMe(signal: AbortSignal): Promise<AdminProfile> {
  const result = await adminRequest<AdminSessionBody>('/api/admin/me', { signal, sessionRequired: false })
  setCsrfToken(result.csrf_token)
  return result.admin
}

export async function logoutAdmin(): Promise<void> {
  try {
    await adminRequest<void>('/api/admin/logout', { method: 'POST', sessionRequired: false })
  } catch (error) {
    // Sesi sudah tidak ada di server: hasil akhirnya sama dengan keluar.
    if (!(error instanceof ApiError && error.kind === 'unauthenticated')) throw error
  }
  setCsrfToken(null)
}

export function fetchAdminDrivers(signal?: AbortSignal): Promise<AdminDriversData> {
  return adminRequest<AdminDriversData>('/api/admin/drivers', { signal })
}

export type DriverChanges = Partial<
  Pick<AdminDriver, 'name' | 'phone' | 'vehicle_type' | 'vehicle_plate' | 'command_alias' | 'is_active' | 'is_on_leave'>
>

export function updateAdminDriver(id: number, changes: DriverChanges): Promise<AdminDriver & { warnings: string[] }> {
  return adminRequest(`/api/admin/drivers/${id}`, { method: 'PATCH', body: changes })
}

export type NewDriver = Pick<AdminDriver, 'name' | 'phone' | 'vehicle_type' | 'vehicle_plate'> & { command_alias?: string }

export function createAdminDriver(driver: NewDriver): Promise<AdminDriver & { warnings: string[] }> {
  return adminRequest('/api/admin/drivers', { method: 'POST', body: driver })
}

export interface TelegramLink {
  code: string
  deep_link: string | null
  expires_at: string
}

export function createTelegramLink(driverId: number): Promise<TelegramLink> {
  return adminRequest(`/api/admin/drivers/${driverId}/telegram-link`, { method: 'POST' })
}

export function fetchAdminBookings(range: { start: string; end: string }, signal?: AbortSignal): Promise<AdminBookingsPage> {
  const params: Record<string, string> =
    range.start === range.end ? { date: range.start, page_size: '100' } : { from: range.start, to: range.end, page_size: '100' }
  return adminRequest('/api/admin/bookings', { params, signal })
}

export function fetchTelegramMessages(onlyFailed: boolean, pageSize: number, signal?: AbortSignal): Promise<TelegramMessagesPage> {
  const params: Record<string, string> = { page_size: String(pageSize) }
  if (onlyFailed) params.status = 'failed'
  return adminRequest('/api/admin/telegram-messages', { params, signal })
}

export function fetchDivisions(signal?: AbortSignal): Promise<{ items: { id: number; name: string }[] }> {
  return adminRequest('/api/admin/divisions', { signal })
}

export interface ScheduleQuery {
  driver_id: number
  start_date: string
  end_date: string
  start_time: string
  end_time: string
  exclude_booking_id?: number
}

export function checkOverlap(query: ScheduleQuery, signal?: AbortSignal): Promise<{ count: number; bookings: AdminBooking[] }> {
  const params = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))
  return adminRequest('/api/admin/bookings/overlap-check', { params, signal })
}

export type BookingBody = Omit<ScheduleQuery, 'exclude_booking_id'> & {
  requester_name: string
  division_id: number
  destination: string
  notes: string
  schedule_type: 'per_jam' | 'full_day'
}

export interface BookingSaved {
  booking: AdminBooking
  overlap_count: number
  warnings: string[]
  telegram: { status: string; error_code: string | null } | null
}

export function createBooking(body: BookingBody): Promise<BookingSaved> {
  return adminRequest('/api/admin/bookings', { method: 'POST', body })
}

export function updateBooking(id: number, changes: Partial<BookingBody>): Promise<BookingSaved> {
  return adminRequest(`/api/admin/bookings/${id}`, { method: 'PATCH', body: changes })
}

export function changeBookingStatus(id: number, action: 'cancel' | 'complete'): Promise<AdminBooking> {
  return adminRequest(`/api/admin/bookings/${id}/${action}`, { method: 'POST' })
}
