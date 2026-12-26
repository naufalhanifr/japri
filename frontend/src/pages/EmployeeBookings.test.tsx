import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AuthProvider, useAuth } from '../auth/AuthContext'
import { ToastProvider } from '../components/Toast'
import { adminBooking } from '../test-fixtures'
import { EmployeeBookings } from './EmployeeBookings'

// Jam sekarang dikunci pagi hari WIB: jam mulai yang sudah lewat dinonaktifkan, jadi tes tidak boleh bergantung pada jam jalan.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T01:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const sari = { id: 1, display_name: 'Sari', npp: '100245', division_id: 1, must_change_password: false }

function stubApi(extra: (url: URL, init?: RequestInit) => Response | null = () => null) {
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x')
    const custom = extra(url, init)
    if (custom) return custom
    if (url.pathname === '/api/admin/me') return json({}, 401)
    if (url.pathname === '/api/employee/me') return json({ employee: sari, csrf_token: 'csrf' })
    if (url.pathname === '/api/employee/drivers') return json({ items: [{ id: 1, name: 'Budi', phone: '0812', vehicle_type: 'Avanza', vehicle_plate: 'B 1 X', linked: true }, { id: 2, name: 'Agus', phone: '0813', vehicle_type: 'Innova', vehicle_plate: 'B 2 X', linked: false }] })
    if (url.pathname === '/api/employee/destination-options/category' && init?.method === 'POST') return json({ id: 7, name: JSON.parse(String(init.body)).name, division_id: 1 }, 201)
    if (url.pathname === '/api/employee/destination-options/category') return json({ items: [{ id: 2, name: 'Rapat' }] })
    if (url.pathname === '/api/employee/divisions') return json({ items: [{ id: 1, name: 'SDM' }] })
    if (url.pathname === '/api/employee/work-hours') return json({ date: url.searchParams.get('date'), start: '07:30', end: '16:30' })
    if (url.pathname === '/api/employee/bookings' && init?.method === 'POST') return json({ booking: adminBooking(9), warnings: [], telegram: null }, 201)
    if (url.pathname === '/api/employee/bookings') return json({ items: [], page: 1, page_size: 10, total: 0 })
    if (url.pathname === '/api/public/dashboard') return json({ generated_at: '2026-11-24T08:00:00+07:00', range: { start_date: '2026-11-24', end_date: '2026-11-24', includes_today: true }, summary: { running: 0, standby: 0, on_leave: 0, total_trips: 0 }, drivers: [], timeline: { start_date: '2026-11-24', end_date: '2026-11-24', items: [] } })
    return json({ items: [] })
  })
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

function renderAt(path: string, element = <EmployeeBookings history={path.endsWith('riwayat')} />) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path={path} element={element} />
            <Route path="/login" element={<p>Login diperlukan</p>} />
            <Route path="/" element={<p>Beranda admin</p>} />
            <Route path="/ganti-sandi" element={<p>Ganti sandi dahulu</p>} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  )
}

async function choose(label: string, option: string) {
  await userEvent.click(await screen.findByRole('combobox', { name: label }))
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(`^${option}`) }))
}

it('shows a driver without Telegram as disabled', async () => {
  stubApi()
  renderAt('/pegawai/booking')
  await userEvent.click(await screen.findByRole('combobox', { name: 'Driver' }))
  expect(await screen.findByRole('option', { name: /^Agus/ })).toHaveAttribute('aria-disabled', 'true')
  expect(screen.getByRole('option', { name: /^Budi/ })).not.toHaveAttribute('aria-disabled', 'true')
})

it('shows the empty state without a button when there is no active driver', async () => {
  stubApi((url) => (url.pathname === '/api/employee/drivers' ? json({ items: [] }) : null))
  renderAt('/pegawai/booking')
  expect(await screen.findByRole('heading', { name: 'Belum Ada Driver Aktif' })).toBeInTheDocument()
  expect(screen.getByText('Belum ada driver yang bisa dipesan. Hubungi admin bila perlu kendaraan.')).toBeInTheDocument()
  expect(screen.queryByRole('link')).not.toBeInTheDocument()
  expect(screen.queryByRole('button')).not.toBeInTheDocument()
  expect(screen.queryByRole('combobox', { name: 'Driver' })).not.toBeInTheDocument()
})

it('creates a new category from the typed name and selects it', async () => {
  const fetcher = stubApi()
  renderAt('/pegawai/booking')
  await userEvent.type(await screen.findByRole('combobox', { name: 'Kategori Tujuan' }), 'Kunjungan')
  await userEvent.click(await screen.findByRole('option', { name: 'Tambah “Kunjungan”' }))
  await waitFor(() => expect(screen.getByRole('combobox', { name: 'Kategori Tujuan' })).toHaveValue('Kunjungan'))
  const post = fetcher.mock.calls.find(([input, init]) => String(input) === '/api/employee/destination-options/category' && init?.method === 'POST')!
  expect(JSON.parse(String(post[1]?.body))).toEqual({ name: 'Kunjungan' })
})

it('shows the Full day hours from the server for the chosen date', async () => {
  stubApi()
  renderAt('/pegawai/booking')
  await userEvent.click(await screen.findByRole('radio', { name: 'Full Day' }))
  expect(await screen.findByText(/Jam kerja 07\.30–16\.30/)).toBeInTheDocument()
})

it('sends anonymous visitors to login', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => json({}, 401)))
  renderAt('/pegawai/booking')
  expect(await screen.findByText('Login diperlukan')).toBeInTheDocument()
})

it('sends an admin away from employee pages', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
    String(input) === '/api/admin/me' ? json({ admin: { id: 1, email: 'a@x.id', display_name: 'Alvin' }, csrf_token: 'c' }) : json({}, 401)))
  renderAt('/pegawai/riwayat')
  expect(await screen.findByText('Beranda admin')).toBeInTheDocument()
})

it('redirects an employee with a temporary password to change it', async () => {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) === '/api/login') return json({ role: 'employee', account: { ...sari, must_change_password: true }, csrf_token: 'csrf' })
    return json({}, 401)
  }))
  function Login() {
    const { login } = useAuth()
    const navigate = useNavigate()
    return <button onClick={() => void login('100245', 'temporary').then(() => navigate('/pegawai/booking'))}>Masuk pegawai</button>
  }
  render(
    <MemoryRouter initialEntries={['/login']}>
      <ToastProvider>
        <AuthProvider>
          <Routes>
            <Route path="/pegawai/booking" element={<EmployeeBookings />} />
            <Route path="/ganti-sandi" element={<p>Ganti sandi dahulu</p>} />
            <Route path="/login" element={<Login />} />
          </Routes>
        </AuthProvider>
      </ToastProvider>
    </MemoryRouter>,
  )
  await userEvent.click(screen.getByRole('button', { name: 'Masuk pegawai' }))
  expect(await screen.findByText('Ganti sandi dahulu')).toBeInTheDocument()
})

it('books on behalf of the signed-in employee without sending requester or division', async () => {
  const fetcher = stubApi()
  renderAt('/pegawai/booking')
  expect(await screen.findByDisplayValue('Sari (100245)')).toBeDisabled()
  expect(screen.getByDisplayValue('SDM')).toBeDisabled()
  await choose('Driver', 'Budi')
  await choose('Kategori Tujuan', 'Rapat')
  await userEvent.type(screen.getByRole('textbox', { name: 'Lokasi Tujuan' }), 'Kantor Pajak')
  await userEvent.click(screen.getByRole('radio', { name: 'Full Day' }))
  await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
  await waitFor(() => expect(fetcher.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(true))
  const request = fetcher.mock.calls.find(([, init]) => init?.method === 'POST')!
  expect(String(request[0])).toBe('/api/employee/bookings')
  expect((request[1]?.headers as Record<string, string>)['X-CSRF-Token']).toBe('csrf')
  const body = JSON.parse(String(request[1]?.body))
  expect(body).toMatchObject({ driver_id: 1, category_id: 2, destination: 'Kantor Pajak', schedule_type: 'full_day' })
  for (const key of ['division_id', 'requester_employee_id', 'requester_name', 'location_id']) expect(body).not.toHaveProperty(key)
})

it('shows only own bookings in history with change and cancel on open ones', async () => {
  stubApi((url) => url.pathname === '/api/employee/bookings' ? json({
    items: [adminBooking(1, { status: 'terjadwal', requester_employee_id: 1 }), adminBooking(2, { status: 'selesai', requester_employee_id: 1 })], page: 1, page_size: 10, total: 2,
  }) : null)
  renderAt('/pegawai/riwayat')
  const rows = (await screen.findAllByRole('row')).slice(1)
  expect(within(rows[0]).getAllByRole('button').map((b) => b.getAttribute('aria-label')?.split(' ')[0])).toEqual(['Detail', 'Ubah', 'Batalkan'])
  expect(within(rows[1]).getAllByRole('button').map((b) => b.getAttribute('aria-label')?.split(' ')[0])).toEqual(['Detail'])
})

it('cancels an own booking after confirming', async () => {
  const fetcher = stubApi((url, init) => {
    if (url.pathname === '/api/employee/bookings/1/cancel' && init?.method === 'POST') return json(adminBooking(1))
    return url.pathname === '/api/employee/bookings' ? json({ items: [adminBooking(1, { status: 'terjadwal', requester_employee_id: 1 })], page: 1, page_size: 10, total: 1 }) : null
  })
  renderAt('/pegawai/riwayat')
  await userEvent.click(await screen.findByRole('button', { name: /^Batalkan pesanan/ }))
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Batalkan Pesanan' }))
  await waitFor(() => expect(fetcher.mock.calls.some(([input]) => String(input) === '/api/employee/bookings/1/cancel')).toBe(true))
})

it('filters history by status across all server pages', async () => {
  stubApi((url) => {
    if (url.pathname !== '/api/employee/bookings') return null
    const paged = url.searchParams.get('page_size') === '100'
    const items = !paged ? [] : url.searchParams.get('page') === '1'
      ? Array.from({ length: 100 }, (_, index) => adminBooking(index + 1))
      : [adminBooking(101, { status: 'selesai', status_label: 'Selesai', destination: 'Kantor Nadia' })]
    return json({ items, page: Number(url.searchParams.get('page')), page_size: paged ? 100 : 10, total: paged ? 101 : 0 })
  })
  renderAt('/pegawai/riwayat')
  await choose('Status', 'Selesai')
  expect(await screen.findByText('Kantor Nadia')).toBeInTheDocument()
})

it('lets an employee mark an own running booking as done (JAPRI-194 B1)', async () => {
  const fetcher = stubApi((url, init) => {
    if (url.pathname === '/api/employee/bookings/1/complete' && init?.method === 'POST') return json(adminBooking(1))
    return url.pathname === '/api/employee/bookings' ? json({ items: [adminBooking(1, { status: 'berjalan', requester_employee_id: 1 })], page: 1, page_size: 10, total: 1 }) : null
  })
  renderAt('/pegawai/riwayat')
  await userEvent.click(await screen.findByRole('button', { name: /^Tandai Selesai pesanan/ }))
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Tandai Selesai' }))
  await waitFor(() => expect(fetcher.mock.calls.some(([input]) => String(input) === '/api/employee/bookings/1/complete')).toBe(true))
})

it('returns focus to the Detail button of the row after Tandai Selesai removes the trigger (JAPRI-203 R3)', async () => {
  let done = false
  stubApi((url, init) => {
    if (url.pathname === '/api/employee/bookings/1/complete' && init?.method === 'POST') { done = true; return json(adminBooking(1)) }
    return url.pathname === '/api/employee/bookings'
      ? json({ items: [adminBooking(1, { status: done ? 'selesai' : 'berjalan', requester_employee_id: 1 })], page: 1, page_size: 10, total: 1 })
      : null
  })
  renderAt('/pegawai/riwayat')
  await userEvent.click(await screen.findByRole('button', { name: /^Tandai Selesai pesanan/ }))
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Tandai Selesai' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /^Tandai Selesai pesanan/ })).not.toBeInTheDocument())
  await waitFor(() => expect(screen.getByRole('button', { name: /^Detail pesanan/ })).toHaveFocus())
})

it('moves focus to the table title when the list becomes empty after Tandai Selesai (JAPRI-203)', async () => {
  let done = false
  stubApi((url, init) => {
    if (url.pathname === '/api/employee/bookings/1/complete' && init?.method === 'POST') { done = true; return json(adminBooking(1)) }
    return url.pathname === '/api/employee/bookings'
      ? json({ items: done ? [] : [adminBooking(1, { status: 'berjalan', requester_employee_id: 1 })], page: 1, page_size: 10, total: done ? 0 : 1 })
      : null
  })
  renderAt('/pegawai/riwayat')
  await userEvent.click(await screen.findByRole('button', { name: /^Tandai Selesai pesanan/ }))
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Tandai Selesai' }))
  expect(await screen.findByText('Belum ada pesanan pada rentang ini.')).toBeInTheDocument()
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Daftar Pesanan' })).toHaveFocus())
})
