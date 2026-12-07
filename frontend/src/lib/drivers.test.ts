import { describe, expect, it } from 'vitest'
import { adminDriver } from '../test-fixtures'
import { driverActions, formatPhone, linkValidHours, needsTelegram, statusDialog } from './drivers'

const labels = (overrides: Parameters<typeof adminDriver>[1]) => driverActions(adminDriver(1, overrides)).map((a) => a.label)
const unlinked = { linked: false, linked_at: null, display_name: null, username: null }

describe('driverActions', () => {
  it('follows S8 for each driver kind', () => {
    expect(labels({})).toEqual(['Ubah', 'Atur Cuti', 'Hubungkan Ulang', 'Nonaktifkan'])
    expect(labels({ is_on_leave: true })).toEqual(['Ubah', 'Akhiri Cuti', 'Hubungkan Ulang', 'Nonaktifkan'])
    expect(labels({ telegram: unlinked })).toEqual(['Buat Tautan Telegram', 'Ubah', 'Atur Cuti', 'Nonaktifkan'])
    expect(labels({ is_active: false, telegram: unlinked })).toEqual(['Ubah', 'Aktifkan Kembali'])
  })
})

describe('needsTelegram', () => {
  it('counts only active drivers without a link', () => {
    expect(needsTelegram(adminDriver(1, { telegram: unlinked }))).toBe(true)
    expect(needsTelegram(adminDriver(1, { is_active: false, telegram: unlinked }))).toBe(false)
    expect(needsTelegram(adminDriver(1))).toBe(false)
  })
})

describe('formatPhone', () => {
  it('groups local numbers by four digits', () => {
    expect(formatPhone('081200000101')).toBe('0812 0000 0101')
    expect(formatPhone('0812345678')).toBe('0812 3456 78')
  })
  it('leaves other formats as stored', () => {
    expect(formatPhone('+6281200000101')).toBe('+6281200000101')
  })
})

describe('statusDialog', () => {
  it('warns about open bookings only when deactivating or starting leave', () => {
    const busy = adminDriver(1, { name: 'Budi', open_bookings_count: 2 })
    expect(statusDialog('deactivate', busy)).toMatchObject({ title: 'Nonaktifkan Budi?', tone: 'danger', warnOpen: true })
    expect(statusDialog('leave_start', busy)).toMatchObject({ title: 'Atur Budi Cuti?', tone: 'primary', warnOpen: true })
    expect(statusDialog('leave_end', busy)).toMatchObject({ title: 'Akhiri Cuti Budi?', warnOpen: false })
    expect(statusDialog('deactivate', adminDriver(2))).toMatchObject({ warnOpen: false })
  })
})

describe('linkValidHours', () => {
  it('rounds the remaining time to whole hours', () => {
    const now = Date.parse('2026-12-01T09:00:00+07:00')
    expect(linkValidHours('2026-12-04T09:00:00+07:00', now)).toBe(72)
    expect(linkValidHours('2026-12-01T09:10:00+07:00', now)).toBe(1)
  })
})
