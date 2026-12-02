import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/Toast'
import { booking, card, dashboard, driver } from '../test-fixtures'
import { Dashboard } from './Dashboard'

let authState: { status: string; admin?: { display_name: string } } = { status: 'anonymous' }
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ state: authState }) }))

function stubApi(handler: (url: string) => Response | Promise<Response>) {
  const fn = vi.fn(async (input: RequestInfo | URL) => handler(String(input)))
  vi.stubGlobal('fetch', fn)
  return fn
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function renderAt(url = '/') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <ToastProvider>
        <Dashboard />
      </ToastProvider>
    </MemoryRouter>,
  )
}

afterEach(() => {
  vi.unstubAllGlobals()
  authState = { status: 'anonymous' }
})

describe('Dashboard (S1)', () => {
  it('renders the four numbers, cards, and timeline for today, without history or a date picker', async () => {
    const overdue = booking({ id: 1, status: 'berjalan', overdue: true, destination: 'Bandara' })
    const api = stubApi(() =>
      json(
        dashboard({
          summary: { running: 1, standby: 1, on_leave: 0, total_trips: 2 },
          drivers: [card(1, { state: 'sedang_jalan', current: overdue, running_count: 1, open_bookings_count: 1 }), card(2)],
          timeline: { start_date: '2026-11-24', end_date: '2026-11-24', items: [{ driver_id: 1, bookings: [overdue] }, { driver_id: 2, bookings: [] }] },
        }),
      ),
    )
    renderAt()
    expect(await screen.findByText(/Terakhir diperbarui 10:00/)).toBeInTheDocument()
    // Judul halaman adalah tanggal hari ini; tanpa sesi admin tidak ada nama di barisnya.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('24 November 2026')
    expect(screen.queryByText('Alvin')).not.toBeInTheDocument()
    // Kartu: Total Trip Hari Ini paling kiri, judul Title Case.
    const summary = screen.getByText('Sedang Jalan', { selector: 'dt' }).closest('dl')!
    expect(within(summary).getAllByRole('term').map((t) => t.textContent)).toEqual(['Total Trip Hari Ini', 'Sedang Jalan', 'Standby', 'Cuti'])
    expect(summary.querySelectorAll('dt svg')).toHaveLength(4)
    expect(screen.getAllByText('Melewati Jam Selesai').length).toBeGreaterThan(0)
    expect(screen.getByRole('heading', { name: 'Jadwal Hari Ini' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Jadwal driver per jam' })).toBeInTheDocument()
    // Riwayat terbaru dan pemilih tanggal sudah tidak ada.
    expect(screen.queryByRole('heading', { name: /Riwayat terbaru/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Lihat semua riwayat' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pilih tanggal|tanggal/i })).not.toBeInTheDocument()
    expect(String(api.mock.calls[0][0])).toBe('/api/public/dashboard')
  })

  it('shows the admin name beside the date when signed in', async () => {
    authState = { status: 'admin', admin: { display_name: 'Alvin' } }
    stubApi(() => json(dashboard()))
    renderAt()
    expect(await screen.findByText('Alvin')).toBeInTheDocument()
  })

  it('shows the error panel on first-load failure and recovers via Coba lagi', async () => {
    const user = userEvent.setup()
    const api = stubApi(() => json({ error: { code: 'x', message: 'x', details: null } }, 500))
    renderAt()
    expect(await screen.findByText('Dashboard belum bisa dimuat')).toBeInTheDocument()
    api.mockImplementation(async () => json(dashboard()))
    await user.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(await screen.findByText(/Terakhir diperbarui 10:00/)).toBeInTheDocument()
  })

  it('shows the 429 copy', async () => {
    stubApi(() => new Response('{}', { status: 429, headers: { 'Retry-After': '30' } }))
    renderAt()
    expect(await screen.findByText('Terlalu banyak permintaan')).toBeInTheDocument()
    expect(screen.getByText('Coba lagi sebentar lagi.')).toBeInTheDocument()
  })

  it('always asks for today, even when the URL carries a date', async () => {
    const api = stubApi(() => json(dashboard()))
    renderAt('/?date=2026-11-25&from=2026-11-20&to=2026-11-26')
    await screen.findByText(/Terakhir diperbarui 10:00/)
    expect(String(api.mock.calls[0][0])).not.toMatch(/date|from|to=/)
  })

  it('shows an empty driver list message (E6)', async () => {
    stubApi(() => json(dashboard({ drivers: [], summary: { running: 0, standby: 0, on_leave: 0, total_trips: 0 } })))
    renderAt()
    expect(await screen.findByText(/Driver yang aktif akan tampil di sini/)).toBeInTheDocument()
  })

  it('opens S2 from a driver card', async () => {
    const user = userEvent.setup()
    const d = driver(1, 'Agus Prasetyo')
    stubApi((url) =>
      url.includes('open-bookings')
        ? json({ driver: d, bookings: [booking({ id: 1, destination: 'Halim' })] })
        : json(dashboard({ drivers: [{ ...card(1), driver: d }] })),
    )
    renderAt()
    await user.click(await screen.findByRole('button', { name: /Agus Prasetyo/ }))
    expect(await screen.findByRole('dialog', { name: 'Rincian Agus Prasetyo' })).toBeInTheDocument()
    expect(await screen.findByText('Tujuan: Halim')).toBeInTheDocument()
  })
})
