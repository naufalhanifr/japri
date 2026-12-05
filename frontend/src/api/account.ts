import { sessionRequest, setCsrfToken } from './session'
import type { AdminProfile, EmployeeProfile } from './types'

export type Account = { role: 'admin'; account: AdminProfile } | { role: 'employee'; account: EmployeeProfile }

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

export async function updateAdminProfile(changes: { display_name?: string; email?: string }): Promise<AdminProfile> {
  return (await sessionRequest<{ admin: AdminProfile }>('/api/admin/profile', { method: 'PATCH', body: changes })).admin
}

export async function updateEmployeeProfile(changes: { display_name?: string; npp?: string }): Promise<EmployeeProfile> {
  return (await sessionRequest<{ employee: EmployeeProfile }>('/api/employee/profile', { method: 'PATCH', body: changes })).employee
}

// Server mencabut sesi setelah sandi diganti, jadi token CSRF ikut dilepas.
export async function changePassword(role: 'admin' | 'employee', currentPassword: string, newPassword: string): Promise<void> {
  await sessionRequest(`/api/${role}/change-password`, { method: 'POST', body: { current_password: currentPassword, new_password: newPassword } })
  setCsrfToken(null)
}
