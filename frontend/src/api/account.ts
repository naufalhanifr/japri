import { sessionRequest, setCsrfToken } from './session'
import type { AdminProfile, DriverProfile, EmployeeProfile } from './types'

export type Account = { role: 'admin'; account: AdminProfile } | { role: 'employee'; account: EmployeeProfile } | { role: 'driver'; account: Pick<DriverProfile, 'id' | 'display_name' | 'must_change_password'> }

// Satu pintu login: NPP untuk pegawai, email untuk admin. Peran ditentukan server dari akunnya.
export async function loginAccount(identifier: string, password: string): Promise<Account> {
  const result = await sessionRequest<Account & { csrf_token: string }>('/api/login', {
    method: 'POST',
    body: { identifier, password },
    sessionRequired: false,
  })
  setCsrfToken(result.csrf_token)
  return { role: result.role, account: result.account } as Account
}

export const fetchAdminProfile = async (signal?: AbortSignal) => (await sessionRequest<{ admin: AdminProfile }>('/api/admin/profile', { signal })).admin

export async function updateAdminProfile(changes: { display_name?: string; email?: string; telegram_link?: string; is_grab_contact?: boolean }): Promise<AdminProfile> {
  return (await sessionRequest<{ admin: AdminProfile }>('/api/admin/profile', { method: 'PATCH', body: changes })).admin
}

export async function updateEmployeeProfile(changes: { display_name?: string; npp?: string }): Promise<EmployeeProfile> {
  return (await sessionRequest<{ employee: EmployeeProfile }>('/api/employee/profile', { method: 'PATCH', body: changes })).employee
}

// Server mencabut sesi setelah sandi diganti, jadi token CSRF ikut dilepas.
export async function changePassword(role: 'admin' | 'employee' | 'driver', currentPassword: string, newPassword: string): Promise<void> {
  await sessionRequest(`/api/${role}/change-password`, { method: 'POST', body: { current_password: currentPassword, new_password: newPassword } })
  setCsrfToken(null)
}

export interface AdminTelegram {
  linked: boolean
  linked_at: string | null
  notify_employee_bookings: boolean
  bot_username: string | null
}

export const fetchAdminTelegram = (signal?: AbortSignal) => sessionRequest<AdminTelegram>('/api/admin/telegram', { signal })

// Kode berlaku 1 jam dan sekali pakai; kode lama hangus.
export const createTelegramLinkCode = () =>
  sessionRequest<{ code: string; deep_link: string; expires_at: string }>('/api/admin/telegram/link-code', { method: 'POST' })

// Saklar notifikasi pesanan pegawai dan aksi driver ke chat pribadi admin (PRD 25).
export const updateAdminTelegramNotify = (notify: boolean) =>
  sessionRequest<AdminTelegram>('/api/admin/telegram/settings', { method: 'PATCH', body: { notify_employee_bookings: notify } })

export const unlinkAdminTelegram = () => sessionRequest<void>('/api/admin/telegram/link', { method: 'DELETE' })
