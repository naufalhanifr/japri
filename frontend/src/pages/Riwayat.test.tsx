import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TelegramMessage } from '../api/types'
import { ToastProvider } from '../components/Toast'
import { adminBooking, adminDriver } from '../test-fixtures'
import { Riwayat } from './Riwayat'

let authState: { status: string } = { status: 'admin' }
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ state: authState }) }))

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fail = () => json({ error: { code: 'internal_error', message: 'x', details: null } }, 500)
const message = (id: number, overrides: Partial<TelegramMessage> = {}): TelegramMessage => ({
  id,
  kind: 'booking_created',
  status: 'sent',
  error_code: null,
  error_detail: null,
  attempts: 1,
  to_group: false,
  driver: { id: 1, name: 'Budi Santoso' },
  booking: { id: 1, destination: 'Bandara Halim', start_at: '2026-11-24T09:00:00+07:00' },
  created_at: '2026-11-24T08:00:00+07:00',
  sent_at: '2026-11-24T08:01:00+07:00',
  ...overrides,
})

function stubApi(routes: { bookings?: (url: URL) => Response; messages?: (url: URL) => Response; status?: () => Response } = {}) {
  const calls: URL[] = []
  const posts: string[] = []
  const deletes: string[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x')
      calls.push(url)
      if (init?.method === 'DELETE') {
        deletes.push(url.pathname)
        return json({ ok: true })
      }
      if (init?.method === 'POST') {
        posts.push(url.pathname)
        return (routes.status ?? (() => json(adminBooking(1))))()
      }
      if (url.pathname === '/api/admin/drivers')
        return json({ items: [adminDriver(1, { name: 'Budi Santoso' }), adminDriver(2, { name: 'Agus Prasetyo' })], summary: { running: 0, standby: 0, on_leave: 0 } })
      if (url.pathname === '/api/admin/divisions') return json({ items: [{ id: 1, name: 'Keuangan' }] })
      if (url.pathname === '/api/admin/bookings') return (routes.bookings ?? (() => json({ items: [], page: 1, page_size: 10, total: 0 })))(url)
      return (routes.messages ?? (() => json({ items: [], page: 1, page_size: 10, total: 0, failed_count: 0 })))(url)
    }),
  )
  return Object.assign(calls, { posts, deletes })
}

const bookingCalls = (calls: URL[]) => calls.filter((c) => c.pathname === '/api/admin/bookings')
const page = (items: unknown[], total = items.length, no = 1) => json({ items, page: no, page_size: 10, total })

function renderAt(url = '/riwayat') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <ToastProvider>
        <Riwayat />
      </ToastProvider>
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('Riwayat Booking', () => {
  it('asks the admin API for newest first, ten per page, inside the default window', async () => {
    const calls = stubApi()
    renderAt()
    expect(await screen.findByText('Belum Ada Riwayat')).toBeInTheDocument()
    const query = bookingCalls(calls)[0].searchParams
    expect([query.get('page'), query.get('page_size'), query.get('order')]).toEqual(['1', '10', 'desc'])
    expect(query.get('from')! < query.get('to')!).toBe(true)
  })

  it('shows history wording, the Aksi column and the cancel reason', async () => {
    stubApi({
      bookings: () =>
        page([
          adminBooking(1, { status: 'terjadwal', destination: 'Kantor Pajak' }),
          adminBooking(2, { status: 'berjalan', end_at: null, destination: 'PN Jakarta' }),
          adminBooking(3, { status: 'dibatalkan', cancelled_by: 'driver', cancel_reason: 'Ban bocor', destination: 'RS Cipto' }),
          adminBooking(4, { status: 'menunggu_konfirmasi', destination: 'Bandara' }),
        ]),
    })
    renderAt()
    expect(await screen.findByText('Menampilkan 1-4 dari 4 pesanan')).toBeInTheDocument()
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['No', 'Tanggal', 'Jam', 'Driver', 'Pemesan', 'Kategori Tujuan', 'Tujuan', 'Status', 'Aksi'])
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getByText('Terkonfirmasi')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Sedang Jalan')).toBeInTheDocument()
    expect(within(rows[1]).getByText('09:00 - selesai')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Dibatalkan').closest('td')).toHaveAttribute('title', 'Dibatalkan oleh driver. Alasan: Ban bocor')
    expect(within(rows[2]).queryByRole('button', { name: /^Ubah pesanan/ })).not.toBeInTheDocument()
    expect(within(rows[2]).getByRole('button', { name: /^Hapus pesanan Budi Santoso/ })).toBeInTheDocument()
    expect(within(rows[3]).getByText('Menunggu Konfirmasi')).toBeInTheDocument()
    expect(within(rows[0]).getAllByRole('button').map((b) => b.getAttribute('aria-label')?.split(' ')[0])).toEqual(['Detail', 'Ubah', 'Batalkan'])
    expect(within(rows[0]).getByText('Budi Santoso')).toBeInTheDocument()
    expect(screen.queryByText(/\+62|08\d{8}/)).not.toBeInTheDocument()
  })

  it('numbers the pages from the total and requests the chosen one', async () => {
    const calls = stubApi({ bookings: (url) => page([adminBooking(1)], 23, Number(url.searchParams.get('page'))) })
    renderAt()
    expect(await screen.findByText('Menampilkan 1-1 dari 23 pesanan')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Halaman 3' }))
    await waitFor(() => expect(bookingCalls(calls).some((c) => c.searchParams.get('page') === '3')).toBe(true))
  })

  it('filters by driver and status from the URL', async () => {
    const calls = stubApi()
    renderAt('/riwayat?driver=2&status=selesai')
    await screen.findByText('Tidak Ada Riwayat untuk Filter Ini')
    const query = bookingCalls(calls)[0].searchParams
    expect([query.get('driver_id'), query.get('status')]).toEqual(['2', 'selesai'])
  })

  it('hides the admin-only history controls from non-admins', async () => {
    authState = { status: 'employee' }
    try {
      stubApi({ bookings: () => page([adminBooking(1, { status: 'dibatalkan', cancel_reason: null })]) })
      renderAt()
      expect(await screen.findByText('Tidak ada aksi')).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Ekspor Excel' })).not.toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Tambah Perjalanan' })).not.toBeInTheDocument()
    } finally {
      authState = { status: 'admin' }
    }
  })

  it('deletes a history row after confirmation and reloads the list', async () => {
    const calls = stubApi({ bookings: () => page([adminBooking(1, { status: 'selesai' })]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Hapus pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Hapus riwayat Budi Santoso?' })
    const before = bookingCalls(calls).length
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hapus' }))
    await waitFor(() => expect(calls.deletes).toEqual(['/api/admin/history/1']))
    await waitFor(() => expect(bookingCalls(calls).length).toBeGreaterThan(before))
  })

  it('cancels from the Aksi column and reloads the list', async () => {
    const calls = stubApi({ bookings: () => page([adminBooking(1, { status: 'terjadwal' })]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Batalkan pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Batalkan Pesanan?' })
    const before = bookingCalls(calls).length
    await userEvent.click(within(dialog).getByRole('button', { name: 'Batalkan Pesanan' }))
    await waitFor(() => expect(calls.posts).toEqual(['/api/admin/bookings/1/cancel']))
    await waitFor(() => expect(bookingCalls(calls).length).toBeGreaterThan(before))
  })

  it('returns focus to the Detail button when the cancelled row loses its action buttons (JAPRI-203 R3)', async () => {
    const calls: { posts: string[] } = stubApi({ bookings: () => page([adminBooking(1, { status: calls.posts.length ? 'dibatalkan' : 'terjadwal' })]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Batalkan pesanan Budi Santoso/ }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Batalkan Pesanan?' })).getByRole('button', { name: 'Batalkan Pesanan' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Batalkan pesanan/ })).not.toBeInTheDocument())
    await waitFor(() => expect(screen.getByRole('button', { name: /^Detail pesanan/ })).toHaveFocus())
  })

  it('moves focus to the table title when the filtered list becomes empty (JAPRI-203)', async () => {
    const calls: { posts: string[] } = stubApi({ bookings: () => (calls.posts.length ? page([]) : page([adminBooking(1, { status: 'berjalan' })])) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Tandai Selesai pesanan Budi Santoso/ }))
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Tandai Selesai?' })).getByRole('button', { name: 'Tandai Selesai' }))
    expect(await screen.findByText('Belum Ada Riwayat')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Daftar Pesanan' })).toHaveFocus())
  })

  it('sorts on the server from the column header (PRD 20 V7)', async () => {
    const calls = stubApi({ bookings: () => page([adminBooking(1)]) })
    renderAt()
    expect(await screen.findByRole('columnheader', { name: 'Tanggal' })).toHaveAttribute('aria-sort', 'descending')
    await userEvent.click(screen.getByRole('button', { name: 'Driver' }))
    expect(await screen.findByRole('columnheader', { name: 'Driver' })).toHaveAttribute('aria-sort', 'ascending')
    const query = bookingCalls(calls).at(-1)!.searchParams
    expect([query.get('sort'), query.get('order'), query.get('page')]).toEqual(['driver', 'asc', '1'])
  })

  it('shows one row per date and warns that delete removes the whole trip (PRD 20 V5)', async () => {
    const trip = { status: 'selesai' as const, start_at: '2026-11-23T22:00:00+07:00', end_at: '2026-11-24T10:00:00+07:00' }
    stubApi({ bookings: () => page([
      adminBooking(1, { ...trip, row_date: '2026-11-24', row_start_at: '2026-11-24T00:00:00+07:00', row_end_at: '2026-11-24T10:00:00+07:00' }),
      adminBooking(1, { ...trip, row_date: '2026-11-23', row_start_at: '2026-11-23T22:00:00+07:00', row_end_at: '2026-11-24T00:00:00+07:00' }),
    ]) })
    renderAt()
    expect(await screen.findByText('22:00 - 24:00')).toBeInTheDocument()
    expect(screen.getByText('00:00 - 10:00')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Hapus pesanan Budi Santoso 22:00 - 24:00 23 Nov' }))
    expect(screen.getByText('Seluruh perjalanan 23 Nov – 24 Nov terhapus, bukan hanya baris satu tanggal.')).toBeInTheDocument()
  })

  it('does not call the API for a bad range and says why', async () => {
    const calls = stubApi()
    renderAt('/riwayat?from=2026-11-20&to=2026-11-18')
    expect(await screen.findByText('Perbaiki tanggal di filter untuk melihat hasilnya.')).toBeInTheDocument()
    expect(bookingCalls(calls)).toHaveLength(0)
  })

  it('shows the error state and retries', async () => {
    let first = true
    stubApi({ bookings: () => (first ? ((first = false), fail()) : page([adminBooking(1)])) })
    renderAt()
    expect(await screen.findByText('Riwayat Belum Bisa Dimuat')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Coba Lagi' }))
    expect(await screen.findByText('Menampilkan 1-1 dari 1 pesanan')).toBeInTheDocument()
  })
})

describe('Pesan Telegram', () => {
  it('switches tabs without touching the booking list', async () => {
    const calls = stubApi()
    renderAt()
    await screen.findByText('Belum Ada Riwayat')
    await userEvent.click(screen.getByRole('tab', { name: 'Pesan Telegram' }))
    expect(await screen.findByText('Belum Ada Pesan Terkirim')).toBeInTheDocument()
    expect(screen.getByRole('tab', { name: 'Pesan Telegram' })).toHaveAttribute('aria-selected', 'true')
    expect(bookingCalls(calls)).toHaveLength(1)
  })

  it('explains failed messages, links to Kelola Driver, shows details and pages ten at a time', async () => {
    const calls = stubApi({
      messages: (url) =>
        url.searchParams.get('status') === 'failed'
          ? json({ items: [message(2, { status: 'failed', error_code: 'not_linked' })], page: 1, page_size: 10, total: 1, failed_count: 1 })
          : json({
              items: [message(1), message(2, { status: 'failed', error_code: 'not_linked' }), message(3, { to_group: true, kind: 'booking_confirmed' })],
              page: 1,
              page_size: 10,
              total: 25,
              failed_count: 1,
            }),
    })
    renderAt('/riwayat?tab=telegram')
    const log = await screen.findByRole('region', { name: 'Pesan Telegram' })
    expect(await within(log).findByText('Driver belum terhubung ke Telegram. Minta driver membuka bot dan menekan Start.')).toBeInTheDocument()
    expect(within(log).getByRole('link', { name: 'Buka Kelola Driver' })).toHaveAttribute('href', '/admin/driver')
    expect(within(log).getByText('Grup · Grup Driver')).toBeInTheDocument()
    expect(within(log).getByRole('button', { name: 'Halaman 3' })).toBeInTheDocument()
    expect(calls.find((c) => c.pathname === '/api/admin/telegram-messages')?.searchParams.get('page_size')).toBe('10')

    expect(within(log).queryByRole('radio', { name: /Gagal/ })).not.toBeInTheDocument()
    await userEvent.click(within(log).getAllByRole('button', { name: 'Detail' })[1])
    const dialog = await screen.findByRole('dialog', { name: 'Detail Pesan' })
    expect(within(dialog).getByText(/Terkirim|Gagal/, { selector: 'p' })).toBeInTheDocument()
    // Tombol Tutup di bawah dialog (ikon X di kepala juga bernama Tutup).
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Tutup' }).at(-1)!)
  })
})
