import { render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, type To } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChangePassword } from '../pages/ChangePassword'
import { ErrorRoute } from '../pages/ErrorRoute'
import { Masuk } from '../pages/Masuk'
import { AuthProvider } from './AuthContext'
import { PasswordGate } from './PasswordGate'
import { RequireAdmin } from './RequireAdmin'

afterEach(() => vi.unstubAllGlobals())

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const sari = { id: 1, display_name: 'Sari', npp: '100245', division_id: 1, must_change_password: false }
const budi = { id: 3, display_name: 'Budi', vehicle_type: 'Avanza', vehicle_plate: 'B 1 X', must_change_password: false }
const alvin = { id: 2, email: 'a@x.id', display_name: 'Alvin', is_superadmin: true }

type Session = 'admin' | 'employee' | 'driver'
function stub(role: Session, mustChange = false) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input), 'http://x').pathname
    if (path === '/api/admin/me') return role === 'admin' ? json({ admin: { ...alvin, must_change_password: mustChange }, csrf_token: 'c' }) : json({}, 401)
    if (path === '/api/employee/me') return role === 'employee' ? json({ employee: { ...sari, must_change_password: mustChange }, csrf_token: 'c' }) : json({}, 401)
    if (path === '/api/driver/me') return role === 'driver' ? json({ driver: { ...budi, must_change_password: mustChange }, csrf_token: 'c' }) : json({}, 401)
    return json({}, 401)
  }))
}

function renderAt(entry: To | { pathname: string; state?: unknown }) {
  return render(
    <MemoryRouter initialEntries={[entry as string]}>
      <AuthProvider>
        <PasswordGate>
          <Routes>
            <Route path="/" element={<p>Dashboard</p>} />
            <Route path="/riwayat" element={<RequireAdmin anonymousTo="/"><p>Riwayat admin</p></RequireAdmin>} />
            <Route path="/admin/driver" element={<RequireAdmin><p>Kelola driver</p></RequireAdmin>} />
            <Route path="/login" element={<Masuk />} />
            <Route path="/pegawai/booking" element={<p>Pesan Driver</p>} />
            <Route path="/pegawai/riwayat" element={<p>Riwayat pegawai</p>} />
            <Route path="/ganti-sandi" element={<ChangePassword />} />
            <Route path="/galat/:kode" element={<ErrorRoute />} />
          </Routes>
        </PasswordGate>
      </AuthProvider>
    </MemoryRouter>,
  )
}

describe('pegawai dan driver di halaman admin (JAPRI-213 F1)', () => {
  it('sends an employee to the employee home instead of a skeleton', async () => {
    stub('employee')
    renderAt('/riwayat')
    expect(await screen.findByText('Pesan Driver')).toBeInTheDocument()
  })

  it('sends a driver to the dashboard', async () => {
    stub('driver')
    renderAt('/admin/driver')
    expect(await screen.findByText('Dashboard')).toBeInTheDocument()
  })
})

describe('akun wajib ganti password (JAPRI-213 F6)', () => {
  it.each<Session>(['admin', 'employee', 'driver'])('keeps a %s with a temporary password on Ganti Password on any page', async (role) => {
    stub(role, true)
    renderAt('/admin/driver')
    expect(await screen.findByRole('heading', { name: 'Ganti Password' })).toBeInTheDocument()
  })

  it('does not redirect an account that has no temporary password', async () => {
    stub('admin', false)
    renderAt('/admin/driver')
    expect(await screen.findByText('Kelola driver')).toBeInTheDocument()
  })
})

describe('kembali ke tujuan awal setelah login (JAPRI-213 F13)', () => {
  it('returns an employee to the page it asked for when it fits the role', async () => {
    stub('employee')
    renderAt({ pathname: '/login', state: { from: '/pegawai/riwayat' } })
    expect(await screen.findByText('Riwayat pegawai')).toBeInTheDocument()
  })

  it('sends an employee to the employee home when the page is for another role', async () => {
    stub('employee')
    renderAt({ pathname: '/login', state: { from: '/admin/driver' } })
    expect(await screen.findByText('Pesan Driver')).toBeInTheDocument()
  })

  it('returns an admin to the admin page it asked for', async () => {
    stub('admin')
    renderAt({ pathname: '/login', state: { from: '/admin/driver' } })
    expect(await screen.findByText('Kelola driver')).toBeInTheDocument()
  })
})

describe('Ganti Password dan halaman galat (JAPRI-213 F2, F3)', () => {
  it('uses neutral wording when the password change is not required', async () => {
    stub('employee', false)
    renderAt('/ganti-sandi')
    expect(await screen.findByText('Ganti password akun Anda. Setelah diganti, login kembali.')).toBeInTheDocument()
    expect(screen.queryByText(/Password sementara harus diganti/)).not.toBeInTheDocument()
    expect(screen.getByLabelText('Password Saat Ini', { selector: 'input' })).toBeInTheDocument()
  })

  it('asks for the temporary password when it is required', async () => {
    stub('employee', true)
    renderAt('/ganti-sandi')
    expect(await screen.findByText(/Password sementara harus diganti/)).toBeInTheDocument()
    expect(screen.getByLabelText('Password Sementara', { selector: 'input' })).toBeInTheDocument()
  })

  it('shows the server error page on /galat/500, not Halaman Tidak Ditemukan', async () => {
    stub('admin')
    renderAt('/galat/500')
    expect(await screen.findByRole('heading', { name: 'Terjadi Gangguan di Server' })).toBeInTheDocument()
    expect(screen.queryByText('Halaman Tidak Ditemukan')).not.toBeInTheDocument()
  })
})
