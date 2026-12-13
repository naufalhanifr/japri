import type { DriverChanges } from '../api/admin'
import type { AdminDriver } from '../api/types'

export type DriverAction = 'edit' | 'telegram' | 'leave_start' | 'leave_end' | 'deactivate' | 'activate'

// Kartu Standby yang belum tertaut Telegram tidak bisa dipesan: lencana Nonaktif dan alasannya, untuk semua peran (JAPRI-207).
// Driver Cuti dan Sedang Jalan tetap memakai keadaannya sendiri.
export const UNLINKED_TEXT = 'Driver belum menghubungkan ke Telegram.'
export const isUnlinked = (card: { bookable?: boolean; state: string | null }) => card.bookable === false && card.state === 'standby'

// Hanya driver aktif yang perlu terhubung: driver nonaktif tidak menerima booking.
export const needsTelegram = (driver: AdminDriver) => driver.is_active && !driver.telegram.linked

// Urutan dan label mengikuti S8.
export function driverActions(driver: AdminDriver): { action: DriverAction; label: string }[] {
  if (!driver.is_active) {
    return [
      { action: 'edit', label: 'Ubah' },
      { action: 'activate', label: 'Aktifkan Kembali' },
    ]
  }
  const leave = driver.is_on_leave
    ? { action: 'leave_end' as const, label: 'Akhiri Cuti' }
    : { action: 'leave_start' as const, label: 'Atur Cuti' }
  const deactivate = { action: 'deactivate' as const, label: 'Nonaktifkan' }
  if (!driver.telegram.linked) {
    return [{ action: 'telegram', label: 'Buat Tautan Telegram' }, { action: 'edit', label: 'Ubah' }, leave, deactivate]
  }
  return [{ action: 'edit', label: 'Ubah' }, leave, { action: 'telegram', label: 'Hubungkan Ulang' }, deactivate]
}

export function formatPhone(phone: string): string {
  return /^\d+$/.test(phone) ? phone.replace(/(\d{4})(?=\d)/g, '$1 ') : phone
}

export type StatusAction = Extract<DriverAction, 'deactivate' | 'activate' | 'leave_start' | 'leave_end'>

// Perubahan status yang lewat dialog S11. Aktifkan kembali tidak punya layar konfirmasi.
export const isConfirmedStatus = (action: DriverAction): action is Exclude<StatusAction, 'activate'> =>
  action === 'deactivate' || action === 'leave_start' || action === 'leave_end'

export const STATUS_CHANGES: Record<StatusAction, DriverChanges> = {
  deactivate: { is_active: false },
  activate: { is_active: true },
  leave_start: { is_on_leave: true },
  leave_end: { is_on_leave: false },
}

// Teks dialog S11.
export function statusDialog(action: Exclude<StatusAction, 'activate'>, driver: AdminDriver) {
  const warnOpen = action !== 'leave_end' && driver.open_bookings_count > 0
  if (action === 'deactivate') {
    return {
      title: `Nonaktifkan ${driver.name}?`,
      body: 'Driver tidak bisa dipilih untuk pesanan dan tidak tampil sebagai Standby. Riwayatnya tetap ada. Tautan Telegram driver ini juga dicabut. Jika diaktifkan kembali, buat tautan Telegram baru.',
      confirmLabel: 'Nonaktifkan',
      tone: 'danger' as const,
      warnOpen,
    }
  }
  if (action === 'leave_start') {
    return {
      title: `Atur ${driver.name} Cuti?`,
      body: 'Driver tidak bisa dipilih untuk pesanan selama Cuti. Kartu di dashboard berstatus Cuti. Tidak ada pesan ke driver.',
      confirmLabel: 'Atur Cuti',
      tone: 'primary' as const,
      warnOpen,
    }
  }
  return {
    title: `Akhiri Cuti ${driver.name}?`,
    body: `${driver.name} bisa dipilih untuk pesanan lagi. Kartu di dashboard kembali berstatus Standby. Tidak ada pesan ke driver.`,
    confirmLabel: 'Akhiri Cuti',
    tone: 'primary' as const,
    warnOpen,
  }
}

// Sisa masa berlaku tautan dari `expires_at` API, dibulatkan ke jam terdekat (minimal 1).
export function linkValidHours(expiresAt: string, now: number): number {
  return Math.max(1, Math.round((Date.parse(expiresAt) - now) / 3_600_000))
}
