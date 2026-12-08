import { render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthContext'
import { AppShell } from '../components/AppShell'
import { ToastProvider } from '../components/Toast'
import { adminBooking } from '../test-fixtures'
import { DriverBookings } from './DriverBookings'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

afterEach(() => vi.unstubAllGlobals())

it('shows only the own bookings of a signed-in driver, with no actions', async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://x')
    if (url.pathname === '/api/driver/me') return json({ driver: { id: 1, display_name: 'Naufal', vehicle_type: 'Innova', vehicle_plate: 'B 1234 KGX', must_change_password: false }, csrf_token: 'c' })
    if (url.pathname === '/api/driver/bookings') return json({ items: [adminBooking(1, { destination: 'Bandara Halim', category_name: 'Rapat' })], page: 1, page_size: 10, total: 1 })
    return json({}, 401)
  })
  vi.stubGlobal('fetch', fetcher)
  render(
    <MemoryRouter initialEntries={['/driver/pesanan']}>
      <ToastProvider>
        <AuthProvider>
          <AppShell><DriverBookings /></AppShell>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  )
  expect(await screen.findByText('Bandara Halim')).toBeInTheDocument()
  expect(screen.getByText('Rapat')).toBeInTheDocument()
  expect(screen.getAllByRole('link', { name: 'Profil' }).length).toBeGreaterThan(0)
  expect(screen.queryByRole('link', { name: 'Pesan Driver' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /^(Ubah|Batalkan|Hapus|Tandai)/ })).not.toBeInTheDocument()
  expect(fetcher.mock.calls.some(([input]) => String(input).startsWith('/api/admin/bookings'))).toBe(false)
})
