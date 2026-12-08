import { describe, expect, it } from 'vitest'
import {
  bookingPayload,
  changedBookingFields,
  changeLabels,
  dayRange,
  emptyBooking,
  END_TIMES,
  START_TIMES,
  timeChoices,
  overlapParams,
  previewLines,
  withStartDate,
  scheduleComplete,
  validateBooking,
  valuesFromBooking,
  workHoursLabel,
  normalizeTime,
  type BookingFormValues,
} from './bookingForm'

const filled: BookingFormValues = {
  ...emptyBooking('2026-11-23'),
  driver_id: '3',
  requester_name: 'Sari ',
  requester_employee_id: '1',
  category_id: '1',
  division_id: '2',
  start_time: '13:00',
  end_time: '16:00',
  destination: 'Bandara Soekarno-Hatta',
}

describe('validateBooking batas waktu', () => {
  const base = { ...emptyBooking('2026-11-23'), driver_id: '1', requester_employee_id: '1', category_id: '1', division_id: '1', destination: 'X', start_date: '2026-11-23' }
  it('menolak jam mulai yang sudah lewat hari ini saja', () => {
    expect(validateBooking({ ...base, start_time: '08:00' }, '2026-11-23', true, '09:30').start_time).toBe('Jam mulai sudah lewat.')
    expect(validateBooking({ ...base, start_time: '09:30' }, '2026-11-23', true, '09:30').start_time).toBeUndefined()
    expect(validateBooking({ ...base, start_date: '2026-11-24', start_time: '08:00' }, '2026-11-23', true, '09:30').start_time).toBeUndefined()
  })
})

describe('validateBooking', () => {
  it('uses the S5 messages for empty fields, and the end time is optional', () => {
    expect(validateBooking(emptyBooking('2026-11-23'), '2026-11-23')).toEqual({
      driver_id: 'Pilih driver.',
      requester_employee_id: 'Pilih pegawai pemesan.',
      category_id: 'Pilih kategori tujuan.',
      division_id: 'Pilih divisi.',
      start_time: 'Isi jam mulai.',
      destination: 'Lokasi tujuan wajib diisi.',
    })
  })
  it('rejects past dates, an end before the start, and long notes', () => {
    expect(validateBooking({ ...filled, start_date: '2026-11-20', end_date: '2026-11-20', end_time: '12:00', notes: 'x'.repeat(501) }, '2026-11-23')).toEqual({
      start_date: 'Pesanan tidak bisa untuk tanggal yang sudah lewat.',
      end_time: 'Jam selesai harus setelah jam mulai.',
      notes: 'Catatan maksimal 500 karakter.',
    })
  })
  it('accepts an empty end time, and past dates when editing', () => {
    expect(validateBooking({ ...filled, end_time: '' }, '2026-11-23')).toEqual({})
    expect(validateBooking({ ...filled, start_date: '2026-11-20' }, '2026-11-23', false)).toEqual({})
  })
  it('asks for no hours on Full day', () => {
    expect(validateBooking({ ...filled, schedule_type: 'full_day', start_time: '', end_time: '' }, '2026-11-23')).toEqual({})
  })
})

describe('bookingPayload', () => {
  it('sends both end fields or neither (D1: one day)', () => {
    expect(bookingPayload(filled)).toMatchObject({ driver_id: 3, division_id: 2, requester_name: 'Sari', end_date: '2026-11-23', end_time: '16:00', notes: '' })
    expect(bookingPayload({ ...filled, end_time: '' })).toMatchObject({ start_time: '13:00', end_date: null, end_time: null })
  })
  it('sends no hours on Full day', () => {
    const payload = bookingPayload({ ...filled, schedule_type: 'full_day' })
    expect(payload).toEqual({
      driver_id: 3,
      requester_name: 'Sari',
      requester_employee_id: 1,
      category_id: 1,
      division_id: 2,
      destination: 'Bandara Soekarno-Hatta',
      notes: '',
      schedule_type: 'full_day',
      start_date: '2026-11-23',
      end_date: '2026-11-23',
    })
  })
})

describe('scheduleComplete and overlapParams', () => {
  it('needs driver, date and a valid time range; the end time may be empty', () => {
    expect(scheduleComplete(filled)).toBe(true)
    expect(scheduleComplete({ ...filled, end_time: '' })).toBe(true)
    expect(scheduleComplete({ ...filled, end_time: '12:00' })).toBe(false)
    expect(scheduleComplete({ ...filled, start_time: '' })).toBe(false)
    expect(scheduleComplete({ ...filled, driver_id: '' })).toBe(false)
    expect(scheduleComplete({ ...filled, schedule_type: 'full_day', start_time: '' })).toBe(true)
  })
  it('leaves out the hours the server must not receive', () => {
    expect(overlapParams(filled)).toEqual({ driver_id: 3, schedule_type: 'per_jam', start_date: '2026-11-23', start_time: '13:00', end_date: '2026-11-23', end_time: '16:00' })
    expect(overlapParams({ ...filled, end_time: '' })).toEqual({ driver_id: 3, schedule_type: 'per_jam', start_date: '2026-11-23', start_time: '13:00' })
    expect(overlapParams({ ...filled, schedule_type: 'full_day' })).toEqual({ driver_id: 3, schedule_type: 'full_day', start_date: '2026-11-23', end_date: '2026-11-23' })
  })
})

describe('previewLines', () => {
  it('matches the confirmation request the driver receives', () => {
    expect(previewLines(filled, 'Keuangan')).toEqual(['Senin, 23 Nov · 13:00–16:00', 'Pemesan: Sari (Keuangan)', 'Kategori Tujuan: -', 'Tujuan: Bandara Soekarno-Hatta'])
    expect(previewLines({ ...filled, end_time: '' }, '')[0]).toBe('Senin, 23 Nov · 13:00 sampai selesai')
    expect(previewLines({ ...filled, schedule_type: 'full_day', notes: 'Bawa papan nama.' }, 'Keuangan', { start: '07:30', end: '16:30' }, 'Rapat')).toEqual([
      'Senin, 23 Nov · Full day (07:30–16:30)',
      'Pemesan: Sari (Keuangan)',
      'Kategori Tujuan: Rapat',
      'Tujuan: Bandara Soekarno-Hatta',
      'Catatan: Bawa papan nama.',
    ])
  })
  it('labels the work hours for the form note', () => {
    expect(workHoursLabel({ start: '07:30', end: '16:30' })).toBe('07.30–16.30')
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
    end_at: '2026-11-23T16:00:00+07:00' as string | null,
  }
  it('offers a short list of half-hour times, with a few late end times', () => {
    expect([START_TIMES[0], START_TIMES[1], START_TIMES.at(-1), START_TIMES.length]).toEqual(['07:00', '07:30', '18:00', 23])
    expect([END_TIMES[0], ...END_TIMES.slice(-3)]).toEqual(['07:30', '20:00', '22:00', '24:00'])
    expect(timeChoices(START_TIMES, '15:25')).toContain('15:25')
    expect(timeChoices(START_TIMES, '15:30')).toBe(START_TIMES)
  })
  it('sends 24:00 as 23:59 and reads it back as 24:00', () => {
    expect(bookingPayload({ ...filled, end_time: '24:00' })).toMatchObject({ end_time: '23:59' })
    expect(valuesFromBooking({ ...source, end_at: '2026-11-23T23:59:00+07:00' }).end_time).toBe('24:00')
  })
  it('fills the form from a booking, with an empty end time when unknown', () => {
    expect(valuesFromBooking(source)).toMatchObject({ driver_id: '3', start_date: '2026-11-23', start_time: '13:00', end_time: '16:00', notes: '' })
    expect(valuesFromBooking({ ...source, end_at: null }).end_time).toBe('')
  })
  it('sends only changed fields and labels them like the server', () => {
    const original = valuesFromBooking(source)
    const changes = changedBookingFields({ ...original, end_time: '17:30', destination: 'Halim' }, original)
    expect(changes).toEqual({ end_time: '17:30', destination: 'Halim' })
    expect(changeLabels(changes)).toEqual(['Tujuan', 'Jadwal'])
    expect(changedBookingFields(original, original)).toEqual({})
  })
  it('clears the end time by sending both end fields as null', () => {
    const original = valuesFromBooking(source)
    expect(changedBookingFields({ ...original, end_time: '' }, original)).toEqual({ end_date: null, end_time: null })
  })
  it('fills the end fields when an unknown end time is given', () => {
    const original = valuesFromBooking({ ...source, end_at: null })
    expect(changedBookingFields({ ...original, end_time: '15:00' }, original)).toEqual({ end_date: '2026-11-23', end_time: '15:00' })
  })
})

describe('booking lintas hari (R5)', () => {
  it('menerima per jam lintas hari dan menolak tanggal selesai sebelum mulai', () => {
    const multi = { ...filled, end_date: '2026-11-24', end_time: '16:00' }
    expect(validateBooking(multi, '2026-11-23')).toEqual({})
    expect(validateBooking({ ...multi, end_date: '2026-11-22' }, '2026-11-23').end_date).toBe('Tanggal selesai sebelum tanggal mulai.')
  })
  it('mengirim tanggal selesai untuk Full day dan per jam lintas hari', () => {
    expect(bookingPayload({ ...filled, schedule_type: 'full_day', end_date: '2026-11-25' })).toMatchObject({ start_date: '2026-11-23', end_date: '2026-11-25' })
    expect(bookingPayload({ ...filled, end_date: '2026-11-24' })).toMatchObject({
      end_date: '2026-11-24',
      start_time: null,
      end_time: null,
      day_slots: [
        { date: '2026-11-23', start_time: '13:00', end_time: '16:00' },
        { date: '2026-11-24', start_time: '13:00', end_time: '16:00' },
      ],
    })
  })
  it('menampilkan rentang hari di pratinjau', () => {
    expect(dayRange({ start_date: '2026-11-23', end_date: '2026-11-24' })).toBe('Senin, 23 Nov – Selasa, 24 Nov')
    expect(dayRange({ start_date: '2026-11-23', end_date: '2026-11-23' })).toBe('Senin, 23 Nov')
  })
})

describe('withStartDate', () => {
  const base = { ...emptyBooking('2026-12-07') }
  it('ikut mengubah tanggal selesai bila perjalanan satu hari', () => {
    const v = withStartDate(base, '2026-12-01')
    expect([v.start_date, v.end_date]).toEqual(['2026-12-01', '2026-12-01'])
  })
  it('menaikkan tanggal selesai yang tertinggal sebelum tanggal mulai baru', () => {
    const v = withStartDate({ ...base, end_date: '2026-12-03' }, '2026-12-05')
    expect([v.start_date, v.end_date]).toEqual(['2026-12-05', '2026-12-05'])
  })
  it('mempertahankan rentang lintas hari bila tanggal selesai berbeda', () => {
    const v = withStartDate({ ...base, start_date: '2026-12-01', end_date: '2026-12-07' }, '2026-12-02')
    expect([v.start_date, v.end_date]).toEqual(['2026-12-02', '2026-12-07'])
  })
})

describe('normalizeTime (PRD 18 T2)', () => {
  it('rapikan ketikan 24 jam menjadi HH:MM', () => {
    expect(normalizeTime('9')).toBe('09:00')
    expect(normalizeTime('0900')).toBe('09:00')
    expect(normalizeTime('09.00')).toBe('09:00')
    expect(normalizeTime(' 13:30 ')).toBe('13:30')
  })
  it('menolak jam yang tidak valid', () => {
    expect(normalizeTime('25:00')).toBeNull()
    expect(normalizeTime('12:60')).toBeNull()
    expect(normalizeTime('123')).toBeNull()
    expect(normalizeTime('abc')).toBeNull()
    expect(normalizeTime('24:00')).toBeNull()
  })
  it('kosong dan Sampai Selesai hanya untuk jam selesai, 24:00 hanya untuk jam selesai', () => {
    expect(normalizeTime('')).toBe('')
    expect(normalizeTime('Sampai Selesai', { open: true })).toBe('')
    expect(normalizeTime('Sampai Selesai')).toBeNull()
    expect(normalizeTime('24:00', { open: true, midnight: true })).toBe('24:00')
  })
})

describe('Sampai Selesai per hari (PRD 18 T3)', () => {
  it('mengirim end_time null untuk hari tanpa jam selesai dan tidak memblokir validasi', () => {
    const multi = { ...filled, end_date: '2026-11-24', day_slots: [{ date: '2026-11-23', start_time: '13:00', end_time: '' }] }
    expect(validateBooking(multi, '2026-11-23')).toEqual({})
    expect(bookingPayload(multi)).toMatchObject({ day_slots: [
      { date: '2026-11-23', start_time: '13:00', end_time: null },
      { date: '2026-11-24', start_time: '13:00', end_time: '16:00' },
    ] })
    expect(scheduleComplete(multi)).toBe(true)
  })
  it('menolak jam mulai kosong dan jam yang tidak valid di tiap hari', () => {
    const multi = { ...filled, end_date: '2026-11-24', day_slots: [{ date: '2026-11-23', start_time: '13:00', end_time: '25:00' }] }
    expect(validateBooking(multi, '2026-11-23').day_slots).toBe('Jam tidak valid. Pakai format 24 jam, misalnya 09:00.')
  })
})
