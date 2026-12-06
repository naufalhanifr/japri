import { describe, expect, it } from 'vitest'
import { adminDriver } from '../test-fixtures'
import { aliasFromName, changedFields, duplicatePlateOwner, serverFieldError, validateDriver } from './driverForm'

const values = { name: 'Budi Hartono', command_alias: 'budi', phone: '0812 0000 0101', vehicle_type: 'Toyota Avanza', vehicle_plate: 'B 1 X' }

describe('aliasFromName', () => {
  it('follows the server rule', () => {
    expect(aliasFromName('  Hari Wibowo')).toBe('hari_wibowo')
    expect(aliasFromName('André-Putra')).toBe('andr_putra')
    expect(aliasFromName('!!!')).toBe('driver')
    expect(aliasFromName('A'.repeat(30))).toBe('a'.repeat(24))
  })
  it('adds a number when the code is taken or reserved', () => {
    expect(aliasFromName('Budi', ['budi', 'budi2'])).toBe('budi3')
    expect(aliasFromName('Oke')).toBe('oke2')
  })
})

describe('validateDriver', () => {
  it('accepts a complete form', () => {
    expect(validateDriver(values)).toEqual({})
  })
  it('reports each problem with screen copy', () => {
    expect(validateDriver({ name: ' ', command_alias: 'Budi!', phone: '0812-xx', vehicle_type: '', vehicle_plate: '' })).toEqual({
      name: 'Nama driver wajib diisi.',
      command_alias: 'Kode hanya boleh berisi huruf kecil, angka, dan garis bawah.',
      phone: 'Nomor kontak tidak valid.',
      vehicle_type: 'Jenis kendaraan wajib diisi.',
      vehicle_plate: 'Plat nomor wajib diisi.',
    })
  })
  it('allows an empty code so the server makes one', () => {
    expect(validateDriver({ ...values, command_alias: '' })).toEqual({})
  })
})

describe('duplicatePlateOwner', () => {
  const drivers = [adminDriver(1, { name: 'Budi Santoso', vehicle_plate: 'B 2418 KJD' }), adminDriver(2, { is_active: false, vehicle_plate: 'B 9 X' })]
  it('matches like the server: trimmed and upper case, inactive drivers too', () => {
    expect(duplicatePlateOwner(' b 2418 kjd ', drivers, null)?.name).toBe('Budi Santoso')
    expect(duplicatePlateOwner('b 9 x', drivers, null)?.id).toBe(2)
    expect(duplicatePlateOwner('B2418KJD', drivers, null)).toBeNull()
  })
  it('ignores the driver being edited', () => {
    expect(duplicatePlateOwner('B 2418 KJD', drivers, 1)).toBeNull()
  })
})

describe('serverFieldError', () => {
  it('maps 422 codes to fields', () => {
    expect(serverFieldError('alias_taken', 'budi')).toEqual({ command_alias: 'Kode /budi sudah dipakai driver lain. Pilih kode lain.' })
    expect(serverFieldError('phone_invalid', 'budi')).toEqual({ phone: 'Nomor kontak tidak valid.' })
    expect(serverFieldError('internal_error', 'budi')).toBeNull()
  })
})

describe('changedFields', () => {
  it('sends only trimmed fields that changed', () => {
    const driver = adminDriver(1, { name: 'Budi', command_alias: 'budi', vehicle_type: 'Innova', vehicle_plate: 'B 1 X' })
    expect(changedFields({ name: 'Budi ', command_alias: 'budi', phone: '', vehicle_type: 'Avanza', vehicle_plate: 'B 1 X' }, driver))
      .toEqual({ vehicle_type: 'Avanza' })
    expect(changedFields({ name: 'Budi', command_alias: 'budi', phone: '0812 0000 0101', vehicle_type: 'Innova', vehicle_plate: 'B 1 X' }, driver))
      .toEqual({ phone: '0812 0000 0101' })
  })
})
