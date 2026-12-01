import { describe, expect, it } from 'vitest'
import { bookingPayload, changedBookingFields, changeLabels, emptyBooking, previewLines, scheduleComplete, validateBooking, valuesFromBooking, type BookingFormValues } from './bookingForm'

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

describe('editing helpers', () => {
  const source = {
    driver: { id: 3 },
    requester_name: 'Sari',
    division_id: 2,
    destination: 'Bandara',
    notes: null,
    schedule_type: 'per_jam' as const,
    start_at: '2026-11-23T13:00:00+07:00',
    end_at: '2026-11-23T16:00:00+07:00',
  }
  it('fills the form from a booking', () => {
    expect(valuesFromBooking(source)).toMatchObject({ driver_id: '3', start_date: '2026-11-23', end_date: '2026-11-23', start_time: '13:00', end_time: '16:00', multi_day: false, notes: '' })
    expect(valuesFromBooking({ ...source, end_at: '2026-11-25T08:00:00+07:00' }).multi_day).toBe(true)
  })
  it('sends only changed fields and labels them like the server', () => {
    const original = valuesFromBooking(source)
    const changes = changedBookingFields({ ...original, end_time: '17:30', destination: 'Halim' }, original)
    expect(changes).toEqual({ end_time: '17:30', destination: 'Halim' })
    expect(changeLabels(changes)).toEqual(['Tujuan', 'Jadwal'])
    expect(changedBookingFields(original, original)).toEqual({})
  })
})
