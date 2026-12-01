import { describe, expect, it } from 'vitest'
import { bookingPayload, emptyBooking, previewLines, scheduleComplete, validateBooking, type BookingFormValues } from './bookingForm'

const filled: BookingFormValues = {
  ...emptyBooking('2026-11-23'),
  driver_id: '3',
  requester_name: 'Sari ',
  division_id: '2',
  start_time: '13:00',
  end_time: '16:00',
  destination: 'Bandara Soekarno-Hatta',
}

describe('validateBooking', () => {
  it('uses the S5 messages for empty fields', () => {
    expect(validateBooking(emptyBooking('2026-11-23'), '2026-11-23')).toEqual({
      driver_id: 'Pilih driver.',
      requester_name: 'Nama pemesan wajib diisi.',
      division_id: 'Pilih divisi.',
      start_time: 'Isi jam mulai.',
      end_time: 'Isi jam selesai.',
      destination: 'Tujuan wajib diisi.',
    })
  })
  it('rejects past dates, an end before the start, and long notes', () => {
    expect(validateBooking({ ...filled, start_date: '2026-11-20', end_time: '12:00', notes: 'x'.repeat(501) }, '2026-11-23')).toEqual({
      start_date: 'Booking tidak bisa untuk tanggal yang sudah lewat.',
      end_time: 'Jam selesai harus setelah jam mulai.',
      notes: 'Catatan maksimal 500 karakter.',
    })
  })
  it('allows an earlier end time across days, and past dates when editing', () => {
    expect(validateBooking({ ...filled, multi_day: true, end_date: '2026-11-25', end_time: '08:00' }, '2026-11-23')).toEqual({})
    expect(validateBooking({ ...filled, start_date: '2026-11-20' }, '2026-11-23', false)).toEqual({})
  })
})

describe('bookingPayload', () => {
  it('uses the start date as end date unless multi-day', () => {
    expect(bookingPayload({ ...filled, end_date: '2026-11-30' })).toMatchObject({ driver_id: 3, division_id: 2, requester_name: 'Sari', end_date: '2026-11-23', notes: '' })
  })
})

describe('scheduleComplete', () => {
  it('needs driver, date and a valid time range', () => {
    expect(scheduleComplete(filled)).toBe(true)
    expect(scheduleComplete({ ...filled, end_time: '12:00' })).toBe(false)
    expect(scheduleComplete({ ...filled, driver_id: '' })).toBe(false)
  })
})

describe('previewLines', () => {
  it('matches the S5 preview', () => {
    expect(previewLines(filled, 'Keuangan')).toEqual(['Senin, 23 Nov · 13:00-16:00', 'Pemesan: Sari (Keuangan)', 'Tujuan: Bandara Soekarno-Hatta'])
    expect(previewLines({ ...filled, schedule_type: 'full_day', notes: 'Bawa papan nama.' }, 'Keuangan')[0]).toBe('Full day · Senin, 23 Nov · 13:00-16:00')
    expect(previewLines({ ...filled, multi_day: true, end_date: '2026-11-25', start_time: '08:00', end_time: '17:00' }, '')[0]).toBe(
      'Senin, 23 Nov 08:00 - Rabu, 25 Nov 17:00',
    )
  })
})
