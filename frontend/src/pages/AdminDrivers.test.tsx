import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AdminDriver } from '../api/types'
import { adminDriver } from '../test-fixtures'
import { AdminDrivers } from './AdminDrivers'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const list = (items: AdminDriver[]) => json({ items, summary: { running: 0, standby: items.length, on_leave: 0 } })
const unlinked = { linked: false, linked_at: null, display_name: null, username: null }

function stubApi(...responses: (() => Response)[]) {
  const fn = vi.fn(async (input: RequestInfo | URL) => {
    void input
    return (responses.length > 1 ? responses.shift()! : responses[0])()
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

function renderAt(url = '/admin/driver') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <AdminDrivers />
    </MemoryRouter>,
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('Kelola driver (S8)', () => {
  const drivers = [
    adminDriver(1, { name: 'Budi Santoso', command_alias: 'budi', open_bookings_count: 2 }),
    adminDriver(2, { name: 'Agus Prasetyo', telegram: unlinked }),
    adminDriver(3, { name: 'Hari Wibowo', is_active: false, state: null, telegram: unlinked }),
  ]

  it('lists drivers with contact, status, and actions', async () => {
    const fetch = stubApi(() => list(drivers))
    renderAt()
    expect(await screen.findByText('3 driver terdaftar. Hanya admin yang melihat kontak.')).toBeInTheDocument()
    expect(String(fetch.mock.calls[0][0])).toContain('/api/admin/drivers')

    const budi = screen.getByRole('article', { name: 'Budi Santoso' })
    expect(within(budi).getByText('Kode perintah /budi')).toBeInTheDocument()
    expect(within(budi).getByText('0812 0000 0101')).toBeInTheDocument()
    expect(within(budi).getByText('Terhubung')).toBeInTheDocument()
    expect(within(budi).getByRole('button', { name: 'Hubungkan ulang Budi Santoso' })).toBeInTheDocument()

    const hari = screen.getByRole('article', { name: 'Hari Wibowo' })
    expect(within(hari).getByText('Nonaktif')).toBeInTheDocument()
    expect(within(hari).getAllByRole('button').map((b) => b.textContent)).toEqual(['Ubah', 'Aktifkan kembali'])
  })

  it('counts only active drivers without Telegram and filters to them', async () => {
    stubApi(() => list(drivers))
    renderAt()
    expect(await screen.findByText('1 driver belum terhubung ke Telegram')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('radio', { name: 'Belum terhubung Telegram (1)' }))
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Agus Prasetyo'])
    await userEvent.click(screen.getByRole('radio', { name: 'Semua driver (3)' }))
    expect(screen.getAllByRole('article')).toHaveLength(3)
  })

  it('opens filtered from the URL and ignores the filter when nobody is unlinked', async () => {
    stubApi(() => list([drivers[0]]))
    renderAt('/admin/driver?telegram=belum_terhubung')
    expect(await screen.findByRole('article', { name: 'Budi Santoso' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Belum terhubung Telegram (0)' })).toBeDisabled()
    expect(screen.queryByText(/belum terhubung ke Telegram/)).not.toBeInTheDocument()
  })

  it('shows the empty state', async () => {
    stubApi(() => list([]))
    renderAt()
    expect(await screen.findByRole('heading', { name: 'Belum ada driver' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Tambah driver' })).toHaveLength(2)
  })

  it('shows the error state and retries', async () => {
    stubApi(() => json({ error: { code: 'internal_error', message: 'x', details: null } }, 500), () => list(drivers))
    renderAt()
    expect(await screen.findByRole('heading', { name: 'Daftar driver belum bisa dimuat' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(await screen.findByRole('article', { name: 'Budi Santoso' })).toBeInTheDocument()
  })
})
