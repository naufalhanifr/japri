export interface SortState { key: string; order: 'asc' | 'desc' }
export interface SortColumn { key: string; label: string }

export const NO_SORT: SortState = { key: '', order: 'asc' }

// Urutan di browser untuk tabel yang dimuat utuh. Tanpa kolom terpilih, urutan server dipertahankan.
export function sortRows<T>(rows: T[], sort: SortState, values: Record<string, (row: T) => string | number>): T[] {
  const value = values[sort.key]
  if (!value) return rows
  const sign = sort.order === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => sign * String(value(a)).localeCompare(String(value(b)), 'id', { numeric: true }))
}
