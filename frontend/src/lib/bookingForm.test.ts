import { describe, expect, it } from 'vitest'
import {
  bookingPayload,
  changedBookingFields,
  dayRange,
  emptyBooking,
  END_TIMES,
  OPEN_END,
  START_TIMES,
  timeChoices,
  overlapParams,
  previewMessage,
  scheduleChanged,
  withStartDate,
  scheduleComplete,
  timeFieldError,
  validateBooking,
  valuesFromBooking,
  workHoursLabel,
  driverBlock,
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
  it('menolak jam mulai 0, 00, dan 24 (di luar 01:00 sampai 23:30)', () => {
    const tomorrow = { ...base, start_date: '2026-11-24', end_date: '2026-11-24', end_time: '12:00' }
    for (const typed of ['0', '00', '00:00', '00:30']) {
      expect(validateBooking({ ...tomorrow, start_time: normalizeTime(typed) ?? typed }, '2026-11-23').start_time).toBe('Jam mulai paling awal 01:00.')
    }
    expect(validateBooking({ ...tomorrow, start_time: normalizeTime('24') ?? '24' }, '2026-11-23').start_time).toMatch(/tidak valid/)
    expect(validateBooking({ ...tomorrow, start_time: '01:00' }, '2026-11-23').start_time).toBeUndefined()
  })
})

describe('validateBooking menit 00/30 (JAPRI-213 N2)', () => {
  const base = { ...emptyBooking('2026-11-23'), driver_id: '1', requester_employee_id: '1', division_id: '1', category_id: '1', destination: 'X', start_date: '2026-11-24', end_date: '2026-11-24', end_time: '12:00' }
  const step = 'Jam harus kelipatan 30 menit, misalnya 09:00 atau 09:30.'

  it.each(['09:15', '09:45', '10:10'])('menolak jam mulai %s dengan teks server', (time) => {
    expect(validateBooking({ ...base, start_time: time }, '2026-11-23').start_time).toBe(step)
  })
  it('menolak jam selesai ganjil, menerima 09:30 dan 24:00', () => {
    expect(validateBooking({ ...base, start_time: '09:00', end_time: '12:10' }, '2026-11-23').end_time).toBe(step)
    expect(validateBooking({ ...base, start_time: '09:30', end_time: '24:00' }, '2026-11-23')).toEqual({})
  })
  it('jam lama yang tidak diubah tetap lolos, yang diubah tidak', () => {
    const original = { ...base, start_time: '09:15', end_time: '12:10' }
    expect(validateBooking(original, '2026-11-23', false, '', { original })).toEqual({})
    expect(validateBooking({ ...original, start_time: '09:20' }, '2026-11-23', false, '', { original }).start_time).toBe(step)
  })
  it('riwayat lampau bebas menit', () => {
    expect(validateBooking({ ...base, start_time: '09:10', end_time: '10:05' }, '2026-11-23', false, '', { anyMinute: true })).toEqual({})
  })
  it('lintas hari memakai teks yang sama', () => {
    const multi = { ...base, end_date: '2026-11-25', day_slots: [{ date: '2026-11-24', start_time: '09:15', end_time: '12:00' }, { date: '2026-11-25', start_time: '09:00', end_time: '12:00' }] }
    expect(validateBooking(multi, '2026-11-23').day_slots).toBe(step)
  })
  it('memetakan 422 server ke isian jam', () => {
    expect(timeFieldError('validation_error', [{ field: 'end_time', reason: 'time_step_invalid' }])).toEqual({ end_time: step })
    expect(timeFieldError('validation_error', [{ field: 'start_time', reason: 'start_too_early' }])).toEqual({ start_time: 'Jam mulai paling awal 01:00.' })
    expect(timeFieldError('validation_error', [{ field: 'name', reason: 'x' }])).toBeNull()
  })
})

describe('validateBooking', () => {
  it('uses the S5 messages for empty fields, including the end time', () => {
    expect(validateBooking(emptyBooking('2026-11-23'), '2026-11-23')).toEqual({
      driver_id: 'Pilih driver.',
      requester_employee_id: 'Pilih pegawai pemesan.',
      category_id: 'Pilih kategori tujuan.',
      division_id: 'Pilih divisi.',
      start_time: 'Isi jam mulai.',
      end_time: 'Pilih jam selesai atau Sampai Selesai.',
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
  it('accepts Sampai Selesai but not an unchosen end time, and past dates when editing', () => {
    expect(validateBooking({ ...filled, end_time: OPEN_END }, '2026-11-23')).toEqual({})
    expect(validateBooking({ ...filled, end_time: '' }, '2026-11-23').end_time).toBe('Pilih jam selesai atau Sampai Selesai.')
    expect(validateBooking({ ...filled, start_date: '2026-11-20' }, '2026-11-23', false)).toEqual({})
  })
  it('asks for no hours on Full day', () => {
    expect(validateBooking({ ...filled, schedule_type: 'full_day', start_time: '', end_time: '' }, '2026-11-23')).toEqual({})
  })
})

describe('bookingPayload', () => {
  it('sends both end fields or neither (D1: one day)', () => {
    expect(bookingPayload(filled)).toMatchObject({ driver_id: 3, division_id: 2, requester_name: 'Sari', end_date: '2026-11-23', end_time: '16:00', notes: '' })
    expect(bookingPayload({ ...filled, end_time: OPEN_END })).toMatchObject({ start_time: '13:00', end_date: null, end_time: null })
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
  it('needs driver, date and a valid time range; the end time must be chosen', () => {
    expect(scheduleComplete(filled)).toBe(true)
    expect(scheduleComplete({ ...filled, end_time: OPEN_END })).toBe(true)
    expect(scheduleComplete({ ...filled, end_time: '' })).toBe(false)
    expect(scheduleComplete({ ...filled, end_time: '12:00' })).toBe(false)
    expect(scheduleComplete({ ...filled, start_time: '' })).toBe(false)
    expect(scheduleComplete({ ...filled, driver_id: '' })).toBe(false)
    expect(scheduleComplete({ ...filled, schedule_type: 'full_day', start_time: '' })).toBe(true)
  })
  it('leaves out the hours the server must not receive', () => {
    expect(overlapParams(filled)).toEqual({ driver_id: 3, schedule_type: 'per_jam', start_date: '2026-11-23', start_time: '13:00', end_date: '2026-11-23', end_time: '16:00' })
    expect(overlapParams({ ...filled, end_time: OPEN_END })).toEqual({ driver_id: 3, schedule_type: 'per_jam', start_date: '2026-11-23', start_time: '13:00' })
    expect(overlapParams({ ...filled, schedule_type: 'full_day' })).toEqual({ driver_id: 3, schedule_type: 'full_day', start_date: '2026-11-23', end_date: '2026-11-23' })
  })
})

describe('previewMessage', () => {
  const now = { driver: 'Budi', division: 'Keuangan', category: 'Rapat' }
  const creator = { name: 'Alvin', role: 'admin' as const }
  it('matches the confirmation request the bot sends', () => {
    expect(previewMessage({ title: 'Konfirmasi Pesanan', asks: true, v: filled, now, creator })).toEqual([
      'Konfirmasi Pesanan', '---', 'Driver: Budi', 'Hari: Senin, 23 November 2026', 'Jam: 13:00 - 16:00',
      'Pemesan: Sari (Keuangan)', 'Kategori Tujuan: Rapat', 'Tujuan: Bandara Soekarno-Hatta', 'Catatan: -',
      '---', 'Pembuat: Alvin (admin)', '', 'Balas /oke untuk menerima jadwal ini, atau /tolak dan alasannya untuk menolak.',
    ])
  })
  it('shows open end, full day hours and the day range like the server', () => {
    const lines = (v: typeof filled, hours?: { start: string; end: string }) => previewMessage({ title: 'T', asks: false, v, now, creator, hours })
    expect(lines({ ...filled, end_time: OPEN_END })).toContain('Jam: 13:00 - selesai')
    expect(lines({ ...filled, schedule_type: 'full_day' }, { start: '07:30', end: '16:30' })).toContain('Jam: 07:30 - 16:30')
    expect(lines({ ...filled, end_date: '2026-11-24' })).toContain('Hari: Senin, 23 November 2026 sampai Selasa, 24 November 2026')
  })
  it('lists changes as "dari ... jadi ..." and asks /oke only when told', () => {
    const lines = previewMessage({ title: 'Jadwal Diubah', asks: false, v: { ...filled, end_time: '17:30', destination: 'Halim' }, now, creator,
      before: { v: filled, names: now } })
    expect(lines).toContain('Berubah: Tujuan dari Bandara Soekarno-Hatta jadi Halim')
    expect(lines).toContain('Berubah: Jadwal dari 23 Nov 2026 13:00 - 16:00 jadi 23 Nov 2026 13:00 - 17:30')
    expect(lines).not.toContain('')
  })
  it('detects schedule changes only', () => {
    expect(scheduleChanged({ ...filled, end_time: '17:30' }, filled)).toBe(true)
    expect(scheduleChanged({ ...filled, destination: 'Halim' }, filled)).toBe(false)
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
  it('offers half-hour times from 01:00 to 24:00', () => {
    expect([START_TIMES[0], START_TIMES.at(-1), START_TIMES.length]).toEqual(['01:00', '23:30', 46])
    expect([END_TIMES[0], END_TIMES.at(-1)]).toEqual(['01:30', '24:00'])
    expect(timeChoices(START_TIMES, '15:25')).toContain('15:25')
    expect(timeChoices(START_TIMES, '15:30')).toBe(START_TIMES)
  })
  it('sends 24:00 as is and reads next-day 00:00 back as 24:00', () => {
    expect(bookingPayload({ ...filled, end_time: '24:00' })).toMatchObject({ end_time: '24:00', end_date: '2026-11-23' })
    expect(valuesFromBooking({ ...source, end_at: '2026-11-24T00:00:00+07:00' })).toMatchObject({ end_time: '24:00', end_date: '2026-11-23' })
    expect(valuesFromBooking({ ...source, end_at: '2026-11-23T23:59:00+07:00' }).end_time).toBe('23:59')
  })
  it('fills the form from a booking, with Sampai Selesai when the end is unknown', () => {
    expect(valuesFromBooking(source)).toMatchObject({ driver_id: '3', start_date: '2026-11-23', start_time: '13:00', end_time: '16:00', notes: '' })
    expect(valuesFromBooking({ ...source, end_at: null }).end_time).toBe(OPEN_END)
  })
  it('sends only changed fields', () => {
    const original = valuesFromBooking(source)
    const changes = changedBookingFields({ ...original, end_time: '17:30', destination: 'Halim' }, original)
    expect(changes).toEqual({ end_time: '17:30', destination: 'Halim' })
    expect(changedBookingFields(original, original)).toEqual({})
  })
  it('clears the end time by sending both end fields as null', () => {
    const original = valuesFromBooking(source)
    expect(changedBookingFields({ ...original, end_time: OPEN_END }, original)).toEqual({ end_date: null, end_time: null })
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

describe('driverBlock (JAPRI-210 T4)', () => {
  it('menjelaskan driver yang tidak bisa dipilih', () => {
    expect(driverBlock(true, 'standby')).toBeNull()
    expect(driverBlock(true, undefined)).toBeNull()
    expect(driverBlock(true, 'cuti')).toBe('Sedang Cuti')
    expect(driverBlock(false, 'cuti')).toBe('Belum terhubung')
  })
})

describe('normalizeTime (PRD 18 T2)', () => {
  it('rapikan ketikan 24 jam menjadi HH:MM', () => {
    expect(normalizeTime('9')).toBe('09:00')
    expect(normalizeTime('0900')).toBe('09:00')
    expect(normalizeTime('930')).toBe('09:30')
    expect(normalizeTime('130')).toBe('01:30')
    expect(normalizeTime('09.00')).toBe('09:00')
    expect(normalizeTime(' 13:30 ')).toBe('13:30')
  })
  it('menolak jam yang tidak valid', () => {
    expect(normalizeTime('25:00')).toBeNull()
    expect(normalizeTime('12:60')).toBeNull()
    expect(normalizeTime('9:5')).toBeNull()
    expect(normalizeTime('9.5')).toBeNull()
    expect(normalizeTime('975')).toBeNull()
    expect(normalizeTime('abc')).toBeNull()
    expect(normalizeTime('24:00')).toBeNull()
  })
  it('Sampai Selesai hanya untuk jam selesai, 24:00 hanya untuk jam selesai', () => {
    expect(normalizeTime('')).toBe('')
    expect(normalizeTime('sampai selesai', { open: true })).toBe(OPEN_END)
    expect(normalizeTime('Sampai Selesai')).toBeNull()
    expect(normalizeTime('24:00', { open: true, midnight: true })).toBe('24:00')
  })
})

describe('Sampai Selesai per hari (PRD 18 T3)', () => {
  it('mengirim end_time null untuk hari Sampai Selesai dan tidak memblokir validasi', () => {
    const multi = { ...filled, end_date: '2026-11-24', day_slots: [{ date: '2026-11-23', start_time: '13:00', end_time: OPEN_END }] }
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
