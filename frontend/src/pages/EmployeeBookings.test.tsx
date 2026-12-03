import { render, screen, within } from '@testing-library/react'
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
