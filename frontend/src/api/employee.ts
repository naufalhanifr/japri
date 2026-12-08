import { ApiError } from './client'
import { sessionRequest, setCsrfToken, type SessionRequestOptions } from './session'
import type { BookingApi, BookingBody, Category } from './admin'
import type { EmployeeProfile } from './types'

interface EmployeeSessionBody { employee: EmployeeProfile; csrf_token: string }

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

export function employeeRequest<T>(path: string, options: SessionRequestOptions = {}): Promise<T> {
  return sessionRequest(`/api/employee${path}`, options)
}

// Pemesan dan divisi diambil server dari sesi pegawai; mengirimnya ditolak (422).
function ownBooking<T extends Partial<BookingBody>>(body: T) {
  const { requester_name, requester_employee_id, division_id, ...rest } = body
  void requester_name; void requester_employee_id; void division_id
  return rest
}

export const employeeBookingApi: BookingApi = {
  grabContactPath: '/api/employee/grab-contact',
  categories: async (_divisionId, signal) => (await employeeRequest<{ items: Category[] }>('/destination-options/category', { signal })).items,
  create: (body) => employeeRequest('/bookings', { method: 'POST', body: ownBooking(body) }),
  // Pemesan dari sesi, jadi hanya items.
  createBatch: (_requester, items) => employeeRequest('/bookings/batch', { method: 'POST', body: { items } }),
  workHours: (date, signal) => employeeRequest('/work-hours', { params: { date }, signal }),
  createCategory: (name) => employeeRequest('/destination-options/category', { method: 'POST', body: { name } }),
  status: (id, action) => employeeRequest(`/bookings/${id}/${action}`, { method: 'POST' }),
  update: (id, changes) => employeeRequest(`/bookings/${id}`, { method: 'PATCH', body: ownBooking(changes) }),
}
