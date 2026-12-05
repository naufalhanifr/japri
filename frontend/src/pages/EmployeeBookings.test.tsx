import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthProvider } from '../auth/AuthContext'
import { adminBooking } from '../test-fixtures'
import { EmployeeBookings } from './EmployeeBookings'
import { useAuth } from '../auth/AuthContext'
import userEvent from '@testing-library/user-event'

afterEach(() => vi.unstubAllGlobals())

it('shows all bookings and restricts actions to the owner', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input)
    if (path === '/api/admin/me') return new Response('{}', { status: 401 })
    if (path === '/api/employee/me') return new Response(JSON.stringify({ employee: { id: 1, display_name: 'Sari', email: 'sari@example.test', division_id: 1, must_change_password: false }, csrf_token: 'csrf' }))
    if (path.startsWith('/api/employee/bookings')) return new Response(JSON.stringify({ items: [adminBooking(1, { requester_employee_id: 1 }), adminBooking(2, { requester_employee_id: 2 })], page: 1, page_size: 10, total: 2 }))
    return new Response(JSON.stringify({ items: [] }))
  }))
  render(<MemoryRouter initialEntries={['/pegawai/jadwal']}><AuthProvider><Routes><Route path="/pegawai/jadwal" element={<EmployeeBookings schedule />} /></Routes></AuthProvider></MemoryRouter>)
  const actions = await screen.findAllByRole('button', { name: 'Ubah' })
  expect(actions).toHaveLength(1)
  expect(screen.getAllByText(/Sari · Budi Santoso/)).toHaveLength(2)
  expect(within(actions[0].parentElement!).getByRole('button', { name: 'Batalkan' })).toBeInTheDocument()
})

it('redirects anonymous visitors to login', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })))
  render(<MemoryRouter initialEntries={['/pegawai/jadwal']}><AuthProvider><Routes><Route path="/pegawai/jadwal" element={<EmployeeBookings schedule />} /><Route path="/login" element={<p>Login diperlukan</p>} /></Routes></AuthProvider></MemoryRouter>)
  expect(await screen.findByText('Login diperlukan')).toBeInTheDocument()
})

it('redirects an employee with a temporary password to change it', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) === '/api/employee/login') return new Response(JSON.stringify({ employee: { id: 1, display_name: 'Sari', email: 'sari@example.test', division_id: 1, must_change_password: true }, csrf_token: 'csrf' }))
    return new Response('{}', { status: 401 })
  }))
  function Login() {
    const { login } = useAuth()
    const navigate = useNavigate()
    return <button onClick={() => void login('sari@example.test', 'temporary', 'employee').then(() => navigate('/pegawai/jadwal'))}>Masuk pegawai</button>
  }
  render(<MemoryRouter initialEntries={['/login']}><AuthProvider><Routes><Route path="/pegawai/jadwal" element={<EmployeeBookings schedule />} /><Route path="/ganti-sandi" element={<p>Ganti sandi dahulu</p>} /><Route path="/login" element={<Login />} /></Routes></AuthProvider></MemoryRouter>)
  await userEvent.click(screen.getByRole('button', { name: 'Masuk pegawai' }))
  expect(await screen.findByText('Ganti sandi dahulu')).toBeInTheDocument()
})

it('submits a booking without letting the client choose the requester or division', async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input)
    if (path === '/api/admin/me') return new Response('{}', { status: 401 })
    if (path === '/api/employee/me') return new Response(JSON.stringify({ employee: { id: 1, display_name: 'Sari', email: 'sari@example.test', division_id: 1, must_change_password: false }, csrf_token: 'csrf' }))
    if (path === '/api/employee/drivers') return new Response(JSON.stringify({ items: [{ id: 1, name: 'Budi' }] }))
    if (path === '/api/employee/destination-options/category') return new Response(JSON.stringify({ items: [{ id: 2, name: 'Rapat' }] }))
    if (path === '/api/employee/destination-options/location') return new Response(JSON.stringify({ items: [{ id: 3, name: 'Kantor' }] }))
    if (path === '/api/employee/divisions') return new Response(JSON.stringify({ items: [{ id: 1, name: 'SDM' }] }))
    if (path === '/api/employee/bookings' && init?.method === 'POST') return new Response('{}', { status: 201 })
    return new Response(JSON.stringify({ items: [], page: 1, page_size: 10, total: 0 }))
  })
  vi.stubGlobal('fetch', fetcher)
  render(<MemoryRouter initialEntries={['/pegawai/booking']}><AuthProvider><Routes><Route path="/pegawai/booking" element={<EmployeeBookings />} /></Routes></AuthProvider></MemoryRouter>)
  await screen.findByRole('option', { name: 'Budi' })
  await userEvent.selectOptions(screen.getByLabelText('Driver'), '1')
  await userEvent.selectOptions(screen.getByLabelText('Kategori tujuan'), '2')
  await userEvent.selectOptions(screen.getByLabelText('Tujuan'), '3')
  await userEvent.selectOptions(screen.getByLabelText('Tipe jadwal'), 'full_day')
  await userEvent.click(screen.getByRole('button', { name: 'Simpan booking' }))
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/employee/bookings', expect.objectContaining({ method: 'POST', body: expect.any(String) })))
  const request = fetcher.mock.calls.find(([path, init]) => String(path) === '/api/employee/bookings' && init?.method === 'POST')!
  expect((request[1]?.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf')
  const body = JSON.parse(String(request[1]?.body))
  expect(body).toMatchObject({ driver_id: 1, category_id: 2, location_id: 3, schedule_type: 'full_day' })
  expect(body).not.toHaveProperty('division_id')
  expect(body).not.toHaveProperty('requester_employee_id')
})

it('filters history across all server pages', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://localhost')
    if (url.pathname === '/api/admin/me') return new Response('{}', { status: 401 })
    if (url.pathname === '/api/employee/me') return new Response(JSON.stringify({ employee: { id: 1, display_name: 'Sari', email: 'sari@example.test', division_id: 1, must_change_password: false }, csrf_token: 'csrf' }))
    if (url.pathname === '/api/employee/bookings') {
      const paged = url.searchParams.get('page_size') === '100'
      const items = !paged ? [] : url.searchParams.get('page') === '1'
        ? Array.from({ length: 100 }, (_, index) => adminBooking(index + 1))
        : [adminBooking(101, { status: 'selesai', status_label: 'Selesai', requester_name: 'Nadia' })]
      return new Response(JSON.stringify({ items, page: Number(url.searchParams.get('page')), page_size: paged ? 100 : 10, total: paged ? 101 : 0 }))
    }
    return new Response(JSON.stringify({ items: [] }))
  }))
  render(<MemoryRouter initialEntries={['/pegawai/riwayat']}><AuthProvider><Routes><Route path="/pegawai/riwayat" element={<EmployeeBookings history />} /></Routes></AuthProvider></MemoryRouter>)
  await userEvent.selectOptions(await screen.findByLabelText('Status'), 'selesai')
  expect(await screen.findByText('Nadia · Budi Santoso')).toBeInTheDocument()
})
