import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TelegramMessage } from '../api/types'
import { adminBooking } from '../test-fixtures'
import { AdminBookings } from './AdminBookings'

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

function stubApi(routes: { bookings?: () => Response; messages?: (url: URL) => Response }) {
  const calls: URL[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://x')
      calls.push(url)
      if (url.pathname === '/api/admin/bookings') return (routes.bookings ?? (() => json({ items: [], page: 1, page_size: 100, total: 0 })))()
      return (routes.messages ?? (() => json({ items: [], page: 1, page_size: 20, total: 0, failed_count: 0 })))(url)
    }),
  )
  return calls
}

const page = (items: unknown[]) => json({ items, page: 1, page_size: 100, total: items.length })

function renderAt(url = '/admin/booking') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <AdminBookings />
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('Jadwal booking (S5)', () => {
  it('lists bookings with status and the actions each status allows', async () => {
    stubApi({
      bookings: () =>
        page([
          adminBooking(1, { status: 'selesai', destination: 'Kantor Pajak' }),
          adminBooking(2, { status: 'berjalan', overdue: true, destination: 'PN Jakarta', end_at: '2026-11-24T11:00:00+07:00' }),
          adminBooking(3, { status: 'dibatalkan', destination: 'RS Cipto' }),
        ]),
    })
    renderAt()
    expect(await screen.findByText('3 booking · urut jam mulai')).toBeInTheDocument()
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getAllByRole('button').map((b) => b.textContent)).toEqual(['Ubah'])
    expect(within(rows[1]).getAllByRole('button').map((b) => b.textContent)).toEqual(['Ubah', 'Batalkan', 'Tandai selesai'])
    expect(within(rows[1]).getByText('Melewati jam selesai')).toBeInTheDocument()
    expect(within(rows[1]).getByText('Sudah lewat jam selesai 11:00. Belum ditandai selesai.')).toBeInTheDocument()
    expect(within(rows[2]).getByText('Tidak ada aksi')).toBeInTheDocument()
  })

  it('asks the API for the date in the URL and shows the empty state', async () => {
    const calls = stubApi({})
    renderAt('/admin/booking?date=2026-11-30')
    expect(await screen.findByText('Belum ada jadwal pada tanggal ini')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Jadwal tanggal ini' })).toBeInTheDocument()
    expect(calls.find((c) => c.pathname === '/api/admin/bookings')?.searchParams.get('date')).toBe('2026-11-30')
  })

  it('shows the error state and retries', async () => {
    let first = true
    stubApi({
      bookings: () => {
        if (first) {
          first = false
          return fail()
        }
        return page([adminBooking(1)])
      },
    })
    renderAt()
    expect(await screen.findByText('Jadwal belum bisa dimuat')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'Coba lagi' })[0])
    expect(await screen.findByText('1 booking · urut jam mulai')).toBeInTheDocument()
  })
})

describe('Log Telegram (S5)', () => {
  it('explains failed messages, links to Kelola driver, and filters to failures', async () => {
    const calls = stubApi({
      messages: (url) =>
        url.searchParams.get('status') === 'failed'
          ? json({ items: [message(2, { status: 'failed', error_code: 'not_linked' })], page: 1, page_size: 20, total: 1, failed_count: 1 })
          : json({
              items: [message(1), message(2, { status: 'failed', error_code: 'not_linked' }), message(3, { to_group: true, kind: 'booking_confirmed' })],
              page: 1,
              page_size: 20,
              total: 3,
              failed_count: 1,
            }),
    })
    renderAt()
    const log = await screen.findByRole('region', { name: 'Pesan Telegram terakhir' })
    expect(await within(log).findByText('Driver belum terhubung ke Telegram. Minta driver membuka bot dan menekan Start.')).toBeInTheDocument()
    expect(within(log).getByRole('link', { name: 'Buka Kelola driver' })).toHaveAttribute('href', '/admin/driver')
    expect(within(log).getByText('Grup · Grup Driver')).toBeInTheDocument()

    await userEvent.click(within(log).getByRole('radio', { name: 'Gagal (1)' }))
    expect(await within(log).findByRole('radio', { name: 'Gagal (1)' })).toBeChecked()
    expect(within(log).getAllByRole('listitem')).toHaveLength(1)
    expect(calls.some((c) => c.searchParams.get('status') === 'failed')).toBe(true)
  })

  it('shows the empty log', async () => {
    stubApi({})
    renderAt()
    expect(await screen.findByText('Belum ada pesan terkirim')).toBeInTheDocument()
  })
})
