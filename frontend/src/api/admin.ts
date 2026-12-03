import { ApiError, requestJson } from './client'
import { bookingPayload } from '../lib/bookingForm'
import type { AdminBooking, AdminBookingStatus, AdminBookingsPage, AdminDriver, AdminDriversData, AdminProfile, EmployeeProfile, TelegramMessagesPage } from './types'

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

interface EmployeeSessionBody { employee: EmployeeProfile; csrf_token: string }
export async function loginEmployee(email: string, password: string): Promise<EmployeeProfile> {
  const result = await adminRequest<EmployeeSessionBody>('/api/employee/login', { method: 'POST', body: { email, password }, sessionRequired: false })
  setCsrfToken(result.csrf_token)
  return result.employee
}
export async function fetchEmployeeMe(signal: AbortSignal): Promise<EmployeeProfile> {
  const result = await adminRequest<EmployeeSessionBody>('/api/employee/me', { signal, sessionRequired: false })
  if (!result.employee || typeof result.csrf_token !== 'string') throw new ApiError('server', 'Balasan sesi tidak valid.')
  setCsrfToken(result.csrf_token)
  return result.employee
}
export async function logoutEmployee(): Promise<void> {
  await adminRequest('/api/employee/logout', { method: 'POST', sessionRequired: false })
  setCsrfToken(null)
}
export async function changeEmployeePassword(currentPassword: string, newPassword: string): Promise<void> {
  await adminRequest('/api/employee/change-password', { method: 'POST', body: { current_password: currentPassword, new_password: newPassword } })
  setCsrfToken(null)
}

export function fetchAdminDrivers(signal?: AbortSignal): Promise<AdminDriversData> {
  return adminRequest<AdminDriversData>('/api/admin/drivers', { signal })
}

export type DriverChanges = Partial<
  Pick<AdminDriver, 'name' | 'phone' | 'vehicle_type' | 'vehicle_plate' | 'command_alias' | 'is_active' | 'is_on_leave'>
> & { earliest_start_time?: string | null }

export function updateAdminDriver(id: number, changes: DriverChanges): Promise<AdminDriver & { warnings: string[] }> {
  return adminRequest(`/api/admin/drivers/${id}`, { method: 'PATCH', body: changes })
}

export type NewDriver = Pick<AdminDriver, 'name' | 'phone' | 'vehicle_type' | 'vehicle_plate'> & { command_alias?: string; earliest_start_time?: string | null }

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

export interface AdminBookingsQuery {
  // Tanpa from dan to, server memakai hari ini. Dua-duanya wajib berpasangan, selisih maksimal 365 hari.
  from?: string
  to?: string
  driverId?: number | null
  status?: AdminBookingStatus | null
  page: number
  pageSize: number
  order: 'asc' | 'desc'
}

export function fetchAdminBookings(query: AdminBookingsQuery, signal?: AbortSignal): Promise<AdminBookingsPage> {
  const params: Record<string, string> = { page: String(query.page), page_size: String(query.pageSize), order: query.order }
  if (query.from && query.to) {
    params.from = query.from
    params.to = query.to
  }
  if (query.driverId) params.driver_id = String(query.driverId)
  if (query.status) params.status = query.status
  return adminRequest('/api/admin/bookings', { params, signal })
}

export function fetchTelegramMessages(
  query: { onlyFailed: boolean; page: number; pageSize: number },
  signal?: AbortSignal,
): Promise<TelegramMessagesPage> {
  const params: Record<string, string> = { page: String(query.page), page_size: String(query.pageSize) }
  if (query.onlyFailed) params.status = 'failed'
  return adminRequest('/api/admin/telegram-messages', { params, signal })
}

export function fetchDivisions(signal?: AbortSignal): Promise<{ items: { id: number; name: string }[] }> {
  return adminRequest('/api/admin/divisions', { signal })
}

export function fetchEmployees(signal?: AbortSignal): Promise<{ items: EmployeeProfile[] }> {
  return adminRequest('/api/admin/employees', { signal })
}

export function createEmployee(body: { email: string; display_name: string; division_id: number; temporary_password: string }): Promise<EmployeeProfile> {
  return adminRequest('/api/admin/employees', { method: 'POST', body })
}

export function importEmployees(file: File): Promise<{ created: number }> {
  return requestJson('/api/admin/employees/import', { method: 'POST', rawBody: file, headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) } })
}

export type DestinationKind = 'category' | 'location'
export interface DestinationOption { id: number; name: string }
export function fetchDestinationOptions(kind: DestinationKind, divisionId: string, signal?: AbortSignal): Promise<{ items: DestinationOption[] }> {
  return adminRequest(`/api/admin/destination-options/${kind}`, { params: { division_id: divisionId }, signal })
}
export function createDestinationOption(kind: DestinationKind, divisionId: string, name: string): Promise<DestinationOption> {
  return adminRequest(`/api/admin/destination-options/${kind}`, { method: 'POST', body: { division_id: Number(divisionId), name } })
}
export function updateDestinationOption(kind: DestinationKind, id: number, changes: { name?: string; is_active?: boolean }): Promise<DestinationOption> {
  return adminRequest(`/api/admin/destination-options/${kind}/${id}`, { method: 'PATCH', body: changes })
}

export function employeeRequest<T>(path: string, options: AdminRequestOptions = {}): Promise<T> {
  return adminRequest(`/api/employee${path}`, options)
}

export interface ScheduleQuery {
  driver_id: number
  schedule_type: 'per_jam' | 'full_day'
  start_date: string
  // Full day tidak mengirim jam. Jam selesai kosong: end_date dan end_time dihilangkan bersama.
  start_time?: string
  end_date?: string
  end_time?: string
  exclude_booking_id?: number
}

export function checkOverlap(query: ScheduleQuery, signal?: AbortSignal): Promise<{ count: number; bookings: AdminBooking[] }> {
  const params = Object.fromEntries(Object.entries(query).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))
  return adminRequest('/api/admin/bookings/overlap-check', { params, signal })
}

export type BookingBody = ReturnType<typeof bookingPayload>

export interface BookingSaved {
  booking: AdminBooking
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
