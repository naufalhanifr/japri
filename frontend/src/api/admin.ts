import { ApiError, requestJson } from './client'
import { bookingPayload } from '../lib/bookingForm'
import { getCsrfToken, sessionRequest, setCsrfToken } from './session'
import type { AdminBooking, AdminBookingStatus, AdminBookingsPage, AdminDriver, AdminDriversData, AdminProfile, EmployeeAccount, TelegramMessagesPage } from './types'

interface AdminSessionBody {
  admin: AdminProfile
  csrf_token: string
}

export async function fetchAdminMe(signal: AbortSignal): Promise<AdminProfile> {
  const result = await sessionRequest<AdminSessionBody>('/api/admin/me', { signal, sessionRequired: false })
  setCsrfToken(result.csrf_token)
  return result.admin
}

export async function logoutAdmin(): Promise<void> {
  try {
    await sessionRequest<void>('/api/admin/logout', { method: 'POST', sessionRequired: false })
  } catch (error) {
    // Sesi sudah tidak ada di server: hasil akhirnya sama dengan keluar.
    if (!(error instanceof ApiError && error.kind === 'unauthenticated')) throw error
  }
  setCsrfToken(null)
}

export function fetchAdminDrivers(signal?: AbortSignal): Promise<AdminDriversData> {
  return sessionRequest<AdminDriversData>('/api/admin/drivers', { signal })
}

export type DriverChanges = Partial<
  Pick<AdminDriver, 'name' | 'phone' | 'vehicle_type' | 'vehicle_plate' | 'command_alias' | 'is_active' | 'is_on_leave'>
> & { earliest_start_time?: string | null }

export function updateAdminDriver(id: number, changes: DriverChanges): Promise<AdminDriver & { warnings: string[] }> {
  return sessionRequest(`/api/admin/drivers/${id}`, { method: 'PATCH', body: changes })
}

export type NewDriver = Pick<AdminDriver, 'name' | 'phone' | 'vehicle_type' | 'vehicle_plate'> & { command_alias?: string; earliest_start_time?: string | null }

export function createAdminDriver(driver: NewDriver): Promise<AdminDriver & { warnings: string[] }> {
  return sessionRequest('/api/admin/drivers', { method: 'POST', body: driver })
}

export interface TelegramLink {
  code: string
  deep_link: string | null
  expires_at: string
}

export function createTelegramLink(driverId: number): Promise<TelegramLink> {
  return sessionRequest(`/api/admin/drivers/${driverId}/telegram-link`, { method: 'POST' })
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
  return sessionRequest('/api/admin/bookings', { params, signal })
}

export function fetchTelegramMessages(
  query: { onlyFailed: boolean; page: number; pageSize: number },
  signal?: AbortSignal,
): Promise<TelegramMessagesPage> {
  const params: Record<string, string> = { page: String(query.page), page_size: String(query.pageSize) }
  if (query.onlyFailed) params.status = 'failed'
  return sessionRequest('/api/admin/telegram-messages', { params, signal })
}

export function fetchDivisions(signal?: AbortSignal): Promise<{ items: { id: number; name: string }[] }> {
  return sessionRequest('/api/admin/divisions', { signal })
}

export function fetchEmployees(signal?: AbortSignal): Promise<{ items: EmployeeAccount[] }> {
  return sessionRequest('/api/admin/employees', { signal })
}

export function createEmployee(body: { npp: string; display_name: string; division_id: number; temporary_password: string }): Promise<EmployeeAccount> {
  return sessionRequest('/api/admin/employees', { method: 'POST', body })
}

export function updateEmployee(id: number, changes: { npp?: string; display_name?: string; division_id?: number }): Promise<EmployeeAccount> {
  return sessionRequest(`/api/admin/employees/${id}`, { method: 'PATCH', body: changes })
}

export function resetEmployeePassword(id: number, temporaryPassword: string): Promise<void> {
  return sessionRequest(`/api/admin/employees/${id}/reset-password`, { method: 'POST', body: { temporary_password: temporaryPassword } })
}

export function deleteEmployee(id: number): Promise<void> {
  return sessionRequest(`/api/admin/employees/${id}`, { method: 'DELETE' })
}

export function importEmployees(file: File): Promise<{ created: number }> {
  const csrfToken = getCsrfToken()
  return requestJson('/api/admin/employees/import', { method: 'POST', rawBody: file, headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ...(csrfToken ? { 'X-CSRF-Token': csrfToken } : {}) } })
}

export interface Category { id: number; name: string }

export function fetchCategories(divisionId: number, signal?: AbortSignal): Promise<{ items: Category[] }> {
  return sessionRequest('/api/admin/destination-options/category', { params: { division_id: String(divisionId) }, signal })
}
export function createCategory(divisionId: number, name: string): Promise<Category> {
  return sessionRequest('/api/admin/destination-options/category', { method: 'POST', body: { division_id: divisionId, name } })
}
export function renameCategory(id: number, name: string): Promise<Category> {
  return sessionRequest(`/api/admin/destination-options/category/${id}`, { method: 'PATCH', body: { name } })
}
// Server menonaktifkan kategori; booking lama tetap menyimpan kategorinya.
export function deleteCategory(id: number): Promise<void> {
  return sessionRequest(`/api/admin/destination-options/category/${id}`, { method: 'DELETE' })
}

export type DestinationKind = 'category' | 'location'
export interface DestinationOption { id: number; name: string }
export function fetchDestinationOptions(kind: DestinationKind, divisionId: string, signal?: AbortSignal): Promise<{ items: DestinationOption[] }> {
  return sessionRequest(`/api/admin/destination-options/${kind}`, { params: { division_id: divisionId }, signal })
}
export function createDestinationOption(kind: DestinationKind, divisionId: string, name: string): Promise<DestinationOption> {
  return sessionRequest(`/api/admin/destination-options/${kind}`, { method: 'POST', body: { division_id: Number(divisionId), name } })
}
export function updateDestinationOption(kind: DestinationKind, id: number, changes: { name?: string; is_active?: boolean }): Promise<DestinationOption> {
  return sessionRequest(`/api/admin/destination-options/${kind}/${id}`, { method: 'PATCH', body: changes })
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
  return sessionRequest('/api/admin/bookings/overlap-check', { params, signal })
}

export type BookingBody = ReturnType<typeof bookingPayload>

export interface BookingSaved {
  booking: AdminBooking
  warnings: string[]
  telegram: { status: string; error_code: string | null } | null
}

export function createBooking(body: BookingBody): Promise<BookingSaved> {
  return sessionRequest('/api/admin/bookings', { method: 'POST', body })
}

export function updateBooking(id: number, changes: Partial<BookingBody>): Promise<BookingSaved> {
  return sessionRequest(`/api/admin/bookings/${id}`, { method: 'PATCH', body: changes })
}

export function changeBookingStatus(id: number, action: 'cancel' | 'complete'): Promise<AdminBooking> {
  return sessionRequest(`/api/admin/bookings/${id}/${action}`, { method: 'POST' })
}
