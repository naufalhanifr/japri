import { describe, expect, it } from 'vitest'
import type { AdminBooking, TelegramMessage } from '../api/types'
import { bookingActions, bookingStatusNote, bookingTimeRange, cancelNote, messageFailure, messageSummary, messageTitle, overlapLine } from './bookings'

const b = (overrides: Partial<AdminBooking>) => ({ start_at: '2026-11-23T08:00:00+07:00', end_at: '2026-11-23T09:30:00+07:00', created_at: '2026-11-23T10:00:00+07:00', ...overrides }) as AdminBooking
const m = (overrides: Partial<TelegramMessage>) =>
  ({ kind: 'booking_created', status: 'sent', error_code: null, to_group: false, driver: { id: 1, name: 'Budi' }, booking: { id: 1, destination: 'Bandara', start_at: '' }, ...overrides }) as TelegramMessage

describe('messageTitle completed', () => {
  it('is neutral about who marked it done (JAPRI-199)', () => {
    expect(messageSummary(m({ kind: 'booking_completed_by_admin', booking: null }))).toBe('Ditandai selesai')
  })
})

describe('bookingActions', () => {
  it('follows S5', () => {
    expect(bookingActions(b({ status: 'dibatalkan' }))).toEqual([])
    expect(bookingActions(b({ status: 'selesai' }))).toEqual([])
    expect(bookingActions(b({ status: 'berjalan' }))).toEqual(['edit', 'cancel', 'complete'])
    expect(bookingActions(b({ status: 'terjadwal' }))).toEqual(['edit', 'cancel'])
    expect(bookingActions(b({ status: 'menunggu_konfirmasi' }))).toEqual(['edit', 'cancel'])
  })
})

describe('bookingTimeRange', () => {
  it('shows dates only for multi-day bookings', () => {
    expect(bookingTimeRange(b({}))).toBe('08:00 - 09:30')
    expect(bookingTimeRange(b({ start_at: '2026-11-22T08:00:00+07:00', end_at: '2026-11-24T17:00:00+07:00' }))).toBe('22 Nov 08:00 - 24 Nov 17:00')
  })
  it('shows the actual finish for a Selesai booking, the plan otherwise (JAPRI-199)', () => {
    const done = { status: 'selesai' as const, completed_at: '2026-11-23T08:45:00+07:00' }
    expect(bookingTimeRange(b(done))).toBe('08:00 - 08:45')
    expect(bookingTimeRange(b({ ...done, end_at: null }))).toBe('08:00 - 08:45')
    expect(bookingTimeRange(b({ status: 'berjalan', completed_at: null }))).toBe('08:00 - 09:30')
  })
  it('says the end is unknown when there is none', () => {
    expect(bookingTimeRange(b({ end_at: null }))).toBe('08:00 - selesai')
  })
})

describe('bookingStatusNote', () => {
  const now = Date.parse('2026-11-23T10:12:30+07:00')
  it('counts waiting minutes and the day of a multi-day trip', () => {
    expect(bookingStatusNote(b({ status: 'menunggu_konfirmasi' }), now, '2026-11-23')).toBe('Menunggu 12 menit')
    expect(bookingStatusNote(b({ status: 'berjalan', start_at: '2026-11-22T08:00:00+07:00', end_at: '2026-11-24T17:00:00+07:00' }), now, '2026-11-23')).toBe('Hari ke-2 dari 3')
    expect(bookingStatusNote(b({ status: 'berjalan' }), now, '2026-11-23')).toBeNull()
    expect(bookingStatusNote(b({ status: 'berjalan', end_at: null }), now, '2026-11-23')).toBeNull()
  })
})

describe('cancelNote', () => {
  it('names who cancelled and keeps the driver reason', () => {
    expect(cancelNote(b({ status: 'berjalan' }))).toBeNull()
    expect(cancelNote(b({ status: 'dibatalkan', cancelled_by: 'driver', cancel_reason: 'Mobil di bengkel' }))).toEqual({ by: 'Dibatalkan oleh driver', reason: 'Mobil di bengkel' })
    expect(cancelNote(b({ status: 'dibatalkan', cancelled_by: 'admin', cancel_reason: null }))).toEqual({ by: 'Dibatalkan oleh admin', reason: null })
    expect(cancelNote(b({ status: 'dibatalkan', cancelled_by: null }))?.by).toBe('Dibatalkan oleh admin')
  })
})

describe('Telegram log rows', () => {
  it('names the group and the message kind', () => {
    expect(messageTitle(m({ to_group: true }))).toBe('Grup · Grup Driver')
    expect(messageTitle(m({ recipient: 'admin', admin: { id: 1, name: 'Alvin' }, driver: null }))).toBe('Admin · Alvin')
    expect(messageSummary(m({ kind: 'booking_cancelled' }))).toBe('Jadwal dibatalkan · Bandara')
    expect(messageSummary(m({ kind: 'booking_confirm_request' }))).toBe('Permintaan konfirmasi · Bandara')
    expect(messageSummary(m({ kind: 'booking_cancelled_by_driver', to_group: true }))).toBe('Dibatalkan oleh driver · Bandara')
    expect(messageSummary(m({ kind: 'booking_confirmed', to_group: true }))).toBe('Konfirmasi Budi · Bandara')
  })
  it('explains failures and links driver problems to Kelola driver', () => {
    expect(messageFailure(m({}))).toBeNull()
    expect(messageFailure(m({ status: 'failed', error_code: 'not_linked' }))?.fixInDrivers).toBe(true)
    expect(messageFailure(m({ status: 'failed', error_code: 'forbidden' }))?.text).toMatch(/memblokir bot/)
    expect(messageFailure(m({ status: 'failed', error_code: 'network' }))).toEqual({
      text: 'Telegram atau jaringan sedang bermasalah. Pesan ini tidak dikirim ulang otomatis.',
      fixInDrivers: false,
    })
  })
})

describe('overlapLine', () => {
  it('marks bookings still waiting for the driver', () => {
    const base = b({ destination: 'Kantor Wilayah Bogor', start_at: '2026-11-23T12:30:00+07:00', end_at: '2026-11-23T14:00:00+07:00' })
    expect(overlapLine({ ...base, status: 'terjadwal' })).toBe('12:30 - 14:00 · Kantor Wilayah Bogor')
    expect(overlapLine({ ...base, status: 'menunggu_konfirmasi' })).toBe('12:30 - 14:00 · Kantor Wilayah Bogor · Menunggu konfirmasi')
  })
})
