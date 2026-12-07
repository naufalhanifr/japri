import { HISTORY_MAX_RANGE_DAYS } from '../config'
import { addDays, formatRangeLabel, formatShortDate, isIsoDate, MAX_DATE, MIN_DATE, validateRange } from './date'
import type { AdminBookingStatus } from '../api/types'

export type HistoryStatus = AdminBookingStatus

// Label khusus Riwayat: terjadwal tampil "Terkonfirmasi" (PRD 18 T8), berjalan "Sedang Jalan". Nilai kode tidak berubah.
export const HISTORY_STATUS_LABEL: Record<HistoryStatus, string> = {
  menunggu_konfirmasi: 'Menunggu Konfirmasi',
  terjadwal: 'Terkonfirmasi',
  berjalan: 'Sedang Jalan',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
}

export const HISTORY_STATUS_OPTIONS: { value: HistoryStatus | ''; label: string }[] = [
  { value: '', label: 'Semua' },
  ...(['menunggu_konfirmasi', 'terjadwal', 'berjalan', 'selesai', 'dibatalkan'] as const).map((value) => ({
    value,
    label: HISTORY_STATUS_LABEL[value],
  })),
]

const isHistoryStatus = (value: string | null): value is HistoryStatus =>
  value !== null && Object.prototype.hasOwnProperty.call(HISTORY_STATUS_LABEL, value)

export type HistoryTab = 'booking' | 'telegram'

export interface HistoryFilters {
  driverId: number | null
  from: string | null
  to: string | null
  status: HistoryStatus | null
}

export interface HistoryParams extends HistoryFilters {
  tab: HistoryTab
  failedOnly: boolean
  page: number
  rangeProblem: string | null
}

const inBounds = (date: string | null): date is string =>
  date !== null && isIsoDate(date) && date >= MIN_DATE && date <= MAX_DATE

// Server meminta from dan to berpasangan dengan rentang maksimal 365 hari, jadi "semua tanggal" tidak ada.
// Tanpa pilihan tanggal, Riwayat memakai jendela setengah tahun ke belakang dan ke depan.
export function defaultWindow(today: string): { from: string; to: string } {
  return { from: addDays(today, -182), to: addDays(today, 182) }
}

export function parseHistorySearch(search: URLSearchParams): HistoryParams {
  const rawDriver = Number(search.get('driver'))
  const rawStatus = search.get('status')
  const rawPage = Number(search.get('page'))
  const rawFrom = search.get('from')
  const rawTo = search.get('to')
  const paired = inBounds(rawFrom) && inBounds(rawTo)
  const from = paired ? rawFrom : null
  const to = paired ? rawTo : null
  const check = from && to ? validateRange(from, to, HISTORY_MAX_RANGE_DAYS) : null
  return {
    tab: search.get('tab') === 'telegram' ? 'telegram' : 'booking',
    failedOnly: search.get('failed') === '1',
    driverId: Number.isInteger(rawDriver) && rawDriver > 0 ? rawDriver : null,
    from,
    to,
    status: isHistoryStatus(rawStatus) ? rawStatus : null,
    page: Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1,
    rangeProblem: check && !check.ok ? check.message : null,
  }
}

export function historyToSearch(filters: HistoryFilters, page = 1): URLSearchParams {
  const params = new URLSearchParams()
  if (filters.driverId !== null) params.set('driver', String(filters.driverId))
  if (filters.from && filters.to) {
    params.set('from', filters.from)
    params.set('to', filters.to)
  }
  if (filters.status) params.set('status', filters.status)
  if (page > 1) params.set('page', String(page))
  return params
}

export const hasFilters = (filters: HistoryFilters) =>
  filters.driverId !== null || filters.from !== null || filters.status !== null

export function dateFilterLabel(from: string, to: string): string {
  return from === to ? `${formatShortDate(from)} ${from.slice(0, 4)}` : formatRangeLabel(from, to)
}
