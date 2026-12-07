import { describe, expect, it } from 'vitest'
import { dateFilterLabel, defaultWindow, historyToSearch, HISTORY_STATUS_OPTIONS, parseHistorySearch } from './historyQuery'
import { inclusiveDays } from './date'

const parse = (query: string) => parseHistorySearch(new URLSearchParams(query))

describe('historyQuery', () => {
  it('reads valid filters and ignores junk', () => {
    expect(parse('driver=3&status=selesai&from=2026-11-01&to=2026-11-20&page=2')).toEqual({
      tab: 'booking', failedOnly: false, driverId: 3, status: 'selesai', from: '2026-11-01', to: '2026-11-20', page: 2, rangeProblem: null,
    })
    expect(parse('driver=abc&status=bukan&from=nope&page=-4')).toEqual({
      tab: 'booking', failedOnly: false, driverId: null, status: null, from: null, to: null, page: 1, rangeProblem: null,
    })
  })

  it('needs both dates; one alone falls back to the default window', () => {
    expect(parse('from=2026-11-01')).toMatchObject({ from: null, to: null })
  })

  it('reads the Telegram tab', () => {
    expect(parse('tab=telegram&failed=1&page=3')).toMatchObject({ tab: 'telegram', failedOnly: true, page: 3 })
  })

  it('accepts all five statuses and labels them for Riwayat', () => {
    for (const status of ['menunggu_konfirmasi', 'terjadwal', 'berjalan', 'selesai', 'dibatalkan']) expect(parse(`status=${status}`).status).toBe(status)
    expect(HISTORY_STATUS_OPTIONS.map((o) => [o.value, o.label])).toEqual([
      ['', 'Semua'],
      ['menunggu_konfirmasi', 'Menunggu Konfirmasi'],
      ['terjadwal', 'Terkonfirmasi'],
      ['berjalan', 'Sedang Jalan'],
      ['selesai', 'Selesai'],
      ['dibatalkan', 'Dibatalkan'],
    ])
  })

  it('reports a bad range with the user-facing message', () => {
    expect(parse('from=2026-11-20&to=2026-11-18').rangeProblem).toBe('Tanggal akhir tidak boleh sebelum tanggal mulai.')
    expect(parse('from=2025-01-01&to=2026-11-24').rangeProblem).toBe('Rentang maksimal 366 hari.')
    expect(parse('from=2025-11-24&to=2026-11-24').rangeProblem).toBeNull()
  })

  it('writes only non-default values', () => {
    const filters = { driverId: 2, from: null, to: null, status: null }
    expect(historyToSearch(filters).toString()).toBe('driver=2')
    expect(historyToSearch(filters, 3).toString()).toBe('driver=2&page=3')
    expect(historyToSearch({ driverId: null, from: '2026-11-01', to: '2026-11-02', status: 'selesai' }).toString()).toBe(
      'from=2026-11-01&to=2026-11-02&status=selesai',
    )
  })

  it('labels the date filter and keeps the default window inside the server cap', () => {
    expect(dateFilterLabel('2026-11-10', '2026-11-10')).toBe('10 Nov 2026')
    expect(dateFilterLabel('2026-11-10', '2026-11-20')).toBe('10 Nov - 20 Nov 2026')
    const { from, to } = defaultWindow('2026-12-02')
    expect(inclusiveDays(from, to)).toBeLessThanOrEqual(365)
  })
})
