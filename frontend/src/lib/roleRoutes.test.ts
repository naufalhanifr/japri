import { describe, expect, it } from 'vitest'
import { afterLogin, roleHome, routeAllowed } from './roleRoutes'

describe('roleRoutes (JAPRI-213 F1, F13)', () => {
  it('sends each role to its home', () => {
    expect(roleHome('employee')).toBe('/pegawai/booking')
    expect(roleHome('driver')).toBe('/')
    expect(roleHome('admin')).toBe('/')
  })

  it('allows only the pages of the role, plus dashboard and profile', () => {
    expect(routeAllowed('admin', '/riwayat?status=selesai')).toBe(true)
    expect(routeAllowed('admin', '/admin/driver')).toBe(true)
    expect(routeAllowed('admin', '/pegawai/booking')).toBe(false)
    expect(routeAllowed('employee', '/admin/driver')).toBe(false)
    expect(routeAllowed('employee', '/riwayat')).toBe(false)
    expect(routeAllowed('employee', '/pegawai/riwayat')).toBe(true)
    expect(routeAllowed('driver', '/driver/pesanan')).toBe(true)
    expect(routeAllowed('driver', '/pegawai/booking')).toBe(false)
    expect(routeAllowed('driver', '/profil')).toBe(true)
    expect(routeAllowed('admin', '/login')).toBe(false)
  })

  it('returns to the original page when it fits the role, else to the role home', () => {
    expect(afterLogin('admin', '/admin/pegawai?q=a')).toBe('/admin/pegawai?q=a')
    expect(afterLogin('employee', '/pegawai/riwayat')).toBe('/pegawai/riwayat')
    expect(afterLogin('employee', '/admin/pegawai')).toBe('/pegawai/booking')
    expect(afterLogin('driver', '/riwayat')).toBe('/')
    expect(afterLogin('employee', undefined)).toBe('/pegawai/booking')
    expect(afterLogin('admin', '//evil.example')).toBe('/')
    expect(afterLogin('admin', '/\\evil.example')).toBe('/')
  })
})
