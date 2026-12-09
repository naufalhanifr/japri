import { describe, expect, it } from 'vitest'
import { NO_SORT, sortRows } from './sort'

describe('sortRows (PRD 20 V7)', () => {
  const rows = [{ n: 'budi', c: 10 }, { n: 'Agus', c: 9 }]
  const values = { n: (r: (typeof rows)[number]) => r.n, c: (r: (typeof rows)[number]) => r.c }
  it('mengurutkan teks tanpa membedakan huruf besar dan angka secara numerik', () => {
    expect(sortRows(rows, { key: 'n', order: 'asc' }, values).map((r) => r.n)).toEqual(['Agus', 'budi'])
    expect(sortRows(rows, { key: 'c', order: 'desc' }, values).map((r) => r.c)).toEqual([10, 9])
    expect(sortRows(rows, NO_SORT, values)).toBe(rows)
  })
})
