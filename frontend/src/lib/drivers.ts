import type { AdminDriver } from '../api/types'

export type DriverAction = 'edit' | 'telegram' | 'leave_start' | 'leave_end' | 'deactivate' | 'activate'

// Hanya driver aktif yang perlu terhubung: driver nonaktif tidak menerima booking.
export const needsTelegram = (driver: AdminDriver) => driver.is_active && !driver.telegram.linked

// Urutan dan label mengikuti S8.
export function driverActions(driver: AdminDriver): { action: DriverAction; label: string }[] {
  if (!driver.is_active) {
    return [
      { action: 'edit', label: 'Ubah' },
      { action: 'activate', label: 'Aktifkan kembali' },
    ]
  }
  const leave = driver.is_on_leave
    ? { action: 'leave_end' as const, label: 'Akhiri Cuti' }
    : { action: 'leave_start' as const, label: 'Atur Cuti' }
  const deactivate = { action: 'deactivate' as const, label: 'Nonaktifkan' }
  if (!driver.telegram.linked) {
    return [{ action: 'telegram', label: 'Buat tautan Telegram' }, { action: 'edit', label: 'Ubah' }, leave, deactivate]
  }
  return [{ action: 'edit', label: 'Ubah' }, leave, { action: 'telegram', label: 'Hubungkan ulang' }, deactivate]
}

export function formatPhone(phone: string): string {
  return /^\d+$/.test(phone) ? phone.replace(/(\d{4})(?=\d)/g, '$1 ') : phone
}
