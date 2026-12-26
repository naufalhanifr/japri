import { describe, expect, it } from 'vitest'
import { safeReturnPath, validateLogin, waitLabel } from './loginForm'

describe('validateLogin', () => {
  it('accepts an email or an NPP, with a password', () => {
    expect(validateLogin(' admin@contoh.id ', 'x')).toEqual({})
    expect(validateLogin('100245', 'x')).toEqual({})
    expect(validateLogin('sari.w-1', 'x')).toEqual({})
  })

  it('flags empty fields', () => {
    expect(validateLogin('', '')).toEqual({ identifier: 'NPP atau email wajib diisi.', password: 'Password wajib diisi.' })
  })

  it('flags an email without a domain suffix and an NPP outside 3-20 letters, digits, dot, dash', () => {
    expect(validateLogin('admin@contoh', 'x').identifier).toMatch(/NPP atau email tidak valid/)
    expect(validateLogin('admin contoh.id', 'x').identifier).toMatch(/NPP atau email tidak valid/)
    expect(validateLogin('ab', 'x').identifier).toMatch(/NPP atau email tidak valid/)
    expect(validateLogin('a'.repeat(21), 'x').identifier).toMatch(/NPP atau email tidak valid/)
  })

  it('does not trim the password', () => {
    expect(validateLogin('a@b.id', '   ')).toEqual({})
  })
})

describe('waitLabel', () => {
  it('rounds up to whole minutes', () => {
    expect(waitLabel(30)).toBe('kurang dari satu menit')
    expect(waitLabel(60)).toBe('1 menit')
    expect(waitLabel(61)).toBe('2 menit')
    expect(waitLabel(900)).toBe('15 menit')
  })
})

describe('safeReturnPath', () => {
  it('keeps internal paths only', () => {
    expect(safeReturnPath('/admin/booking')).toBe('/admin/booking')
    expect(safeReturnPath('//evil.example')).toBe('/')
    expect(safeReturnPath('https://evil.example')).toBe('/')
    expect(safeReturnPath('/\\evil.example')).toBe('/')
    expect(safeReturnPath('/login')).toBe('/')
    expect(safeReturnPath('/masuk')).toBe('/')
    expect(safeReturnPath(undefined)).toBe('/')
  })
})
