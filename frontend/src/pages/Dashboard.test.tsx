import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/Toast'
import { booking, card, dashboard, driver } from '../test-fixtures'
import { Dashboard } from './Dashboard'

let authState: { status: string; admin?: { display_name: string }; employee?: { must_change_password: boolean } } = { status: 'anonymous' }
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
  it('shows Chat Driver in the detail only when signed in, without any phone number', async () => {
    stubApi(() => json(dashboard({ drivers: [card(1)] })))
    const view = renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /Driver 1/ }))
    expect(screen.queryByRole('link', { name: 'Chat Driver' })).not.toBeInTheDocument()
    view.unmount()
    authState = { status: 'admin', admin: { display_name: 'Admin' } }
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /Driver 1/ }))
    const link = await screen.findByRole('link', { name: 'Chat Driver' })
    expect(link).toHaveAttribute('href', '/api/admin/drivers/1/chat')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'))
  })
  it('renders the four numbers, cards, and timeline for today, without history or a date picker', async () => {
    const overdue = booking({ id: 1, status: 'berjalan', overdue: true, destination: 'Bandara' })
    const api = stubApi(() =>
      json(
        dashboard({
          summary: { running: 1, standby: 1, on_leave: 0, total_trips: 2 },
          drivers: [
            card(1, {
              state: 'sedang_jalan',
              current: overdue,
              running_count: 1,
              open_bookings_count: 1,
              next: booking({ id: 5, requester_name: 'Rudi', start_at: '2026-11-24T15:00:00+07:00', end_at: '2026-11-24T16:00:00+07:00' }),
              trips: [overdue],
              trip_total: 1,
            }),
            card(2),
            card(3, { state: 'cuti' }),
          ],
          timeline: { start_date: '2026-11-24', end_date: '2026-11-24', items: [{ driver_id: 1, bookings: [overdue] }, { driver_id: 2, bookings: [] }] },
        }),
      ),
    )
    renderAt()
    expect(await screen.findByText(/Terakhir diperbarui 10:00/)).toBeInTheDocument()
    // Judul halaman adalah tanggal hari ini; tanpa sesi admin tidak ada nama di barisnya.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('24 November 2026')
    expect(screen.queryByText('Alvin')).not.toBeInTheDocument()
    // Kartu: Total Perjalanan Hari Ini paling kiri, judul Title Case.
    const summary = screen.getByText('Sedang Jalan', { selector: 'dt' }).closest('dl')!
    expect(within(summary).getAllByRole('term').map((t) => t.textContent)).toEqual(['Total Perjalanan Hari Ini', 'Sedang Jalan', 'Standby', 'Cuti'])
    expect(summary.querySelectorAll('dt svg')).toHaveLength(4)
    expect(screen.queryByText(/melewati jam selesai/i)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Jadwal Hari Ini' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Jadwal Driver Per Jam' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sari, 09:00 - 11:00, Tujuan Bandara/ })).toHaveTextContent('Sari')
    // Bagian Driver: judul, lalu jumlah driver aktif sebagai deskripsi.
    expect(screen.getByRole('heading', { name: 'Driver', level: 2 })).toBeInTheDocument()
    expect(screen.getByText('3 Driver Aktif')).toBeInTheDocument()
    // Kartu: Berikutnya: jam dengan titik dan pemesan, jumlah memakai kata perjalanan, kartu Cuti tanpa hitungan.
    expect(screen.getByText(/Berikutnya:/).parentElement).toHaveTextContent('Berikutnya: 15.00 · Rudi')
    expect(screen.getByText(/Berikutnya:/).parentElement).toHaveTextContent('Berikutnya: 15.00 · Rudi')
    expect(screen.getByText('1 perjalanan')).toBeInTheDocument()
    expect(screen.getByText('0 perjalanan')).toBeInTheDocument()
    expect(screen.getByText('Tidak bisa dipesan selama Cuti')).toBeInTheDocument()
    expect(screen.queryByText(/booking belum selesai/)).not.toBeInTheDocument()
    // Garis waktu memakai Sedang Jalan di legenda dan menampilkan label 24:00.
    expect(within(screen.getByRole('list', { name: 'Keterangan Warna' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Menunggu Konfirmasi', 'Terkonfirmasi', 'Sedang Jalan', 'Selesai',
    ])
    expect(screen.getByText('24:00')).toBeInTheDocument()
    // Riwayat terbaru dan pemilih tanggal sudah tidak ada.
    expect(screen.queryByRole('heading', { name: /Riwayat terbaru/i })).not.toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Lihat semua riwayat' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Pilih tanggal|tanggal/i })).not.toBeInTheDocument()
    expect(String(api.mock.calls[0][0])).toBe('/api/public/dashboard')
  })


  it('shows Nonaktif with the Telegram reason for a Standby driver who is not linked, for every role (JAPRI-207)', async () => {
    const user = userEvent.setup()
    stubApi(() => json(dashboard({ drivers: [card(1, { bookable: false }), card(2, { bookable: false, state: 'cuti' })] })))
    const guest = renderAt()
    await screen.findAllByText('Driver 1')
    const first = screen.getByRole('button', { name: /Driver 1/ })
    expect(within(first).getByText('Nonaktif')).toBeInTheDocument()
    // Kartu ringkasan Standby tidak menghitung driver Nonaktif.
    expect(within(screen.getByText('Standby', { selector: 'dt' }).parentElement!).getByText('0')).toBeInTheDocument()
    expect(screen.getByText('1 Driver Aktif')).toBeInTheDocument()
    expect(within(first).getByText('Driver belum menghubungkan ke Telegram.')).toBeInTheDocument()
    expect(screen.queryByText(/Login untuk memesan|Hubungi/)).not.toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /Driver 2/ })).getByText('Cuti')).toBeInTheDocument()
    await user.click(first)
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Nonaktif')).toBeInTheDocument()
    expect(within(dialog).getByText('Driver belum menghubungkan ke Telegram.')).toBeInTheDocument()
    guest.unmount()

    authState = { status: 'employee', employee: { must_change_password: false } }
    renderAt()
    expect(within(await screen.findByRole('button', { name: /Driver 1/ })).getByText('Driver belum menghubungkan ke Telegram.')).toBeInTheDocument()
  })

  it('tells a visitor to log in on a bookable Standby driver (JAPRI-207)', async () => {
    stubApi(() => json(dashboard({ drivers: [card(1, { bookable: true })] })))
    renderAt()
    expect(await screen.findByText('Login untuk memesan.')).toBeInTheDocument()
  })

  it('words the Standby hint by role: visitors contact Alvin, signed-in users use Pesan Driver, drivers get no card line', async () => {
    const user = userEvent.setup()
    stubApi(() => json(dashboard({ drivers: [card(1)], grab_contact: { display_name: 'Alvin' } })))
    const guest = renderAt()
    expect(await screen.findByText('Hubungi Alvin lewat telegram atau Login untuk memesan.')).toBeInTheDocument()
    guest.unmount()

    stubApi(() => json(dashboard({ drivers: [card(1)] })))
    const noContact = renderAt()
    expect(await screen.findByText('Login untuk memesan.')).toBeInTheDocument()
    expect(screen.queryByText(/Hubungi/)).not.toBeInTheDocument()
    noContact.unmount()

    authState = { status: 'employee', employee: { must_change_password: false } }
    const employee = renderAt()
    await user.click(await screen.findByRole('button', { name: /Bisa dipesan lewat menu Pesan Driver\./ }))
    expect(await screen.findByText('Driver bisa dipesan lewat menu Pesan Driver.')).toBeInTheDocument()
    expect(screen.queryByText(/Hubungi Alvin/)).not.toBeInTheDocument()
    employee.unmount()

    authState = { status: 'driver' }
    renderAt()
    await user.click(await screen.findByRole('button', { name: /Driver 1/ }))
    expect(await screen.findByText('Driver bisa dipesan.')).toBeInTheDocument()
    expect(screen.queryByText(/lewat menu Pesan Driver|Hubungi Alvin/)).not.toBeInTheDocument()
  })

  it('shows the error panel on first-load failure and recovers via Coba lagi', async () => {
    const user = userEvent.setup()
    const api = stubApi(() => json({ error: { code: 'x', message: 'x', details: null } }, 500))
    renderAt()
    expect(await screen.findByText('Dashboard Belum Bisa Dimuat')).toBeInTheDocument()
    api.mockImplementation(async () => json(dashboard()))
    await user.click(screen.getByRole('button', { name: 'Coba Lagi' }))
    expect(await screen.findByText(/Terakhir diperbarui 10:00/)).toBeInTheDocument()
  })

  it('shows the 429 copy', async () => {
    stubApi(() => new Response('{}', { status: 429, headers: { 'Retry-After': '30' } }))
    renderAt()
    expect(await screen.findByText('Terlalu Banyak Permintaan')).toBeInTheDocument()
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

  it('opens Detail Driver from a driver card using the card trips, without another request', async () => {
    const user = userEvent.setup()
    const d = driver(1, 'Agus Prasetyo')
    const api = stubApi(() =>
      json(dashboard({ drivers: [{ ...card(1), driver: d, trips: [booking({ id: 1, destination: 'Halim' })], trip_total: 1 }] })),
    )
    renderAt()
    await user.click(await screen.findByRole('button', { name: /Agus Prasetyo/ }))
    expect(await screen.findByRole('dialog', { name: 'Detail Driver' })).toHaveTextContent('Tujuan: Halim')
    expect(api.mock.calls.every(([url]) => String(url) === '/api/public/dashboard')).toBe(true)
  })
})
