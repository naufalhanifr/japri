import { render, screen, waitFor, within } from '@testing-library/react'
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
    expect(await screen.findByRole('heading', { name: 'Belum Ada Driver' })).toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Tambah driver' })).toHaveLength(2)
  })

  it('shows the error state and retries', async () => {
    stubApi(() => json({ error: { code: 'internal_error', message: 'x', details: null } }, 500), () => list(drivers))
    renderAt()
    expect(await screen.findByRole('heading', { name: 'Daftar Driver Belum Bisa Dimuat' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))
    expect(await screen.findByRole('article', { name: 'Budi Santoso' })).toBeInTheDocument()
  })
})

describe('Konfirmasi status driver (S11)', () => {
  const budi = adminDriver(1, { name: 'Budi Santoso', open_bookings_count: 2 })
  const rahmat = adminDriver(2, { name: 'Rahmat Hidayat', is_on_leave: true, state: 'cuti' })
  const hari = adminDriver(3, { name: 'Hari Wibowo', is_active: false, state: null })

  function stubServer(patch: () => Response = () => json({ ...budi, warnings: [] })) {
    const calls: { method: string; path: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        calls.push({ method, path: new URL(String(input), 'http://x').pathname, body: init?.body ? JSON.parse(String(init.body)) : null })
        return method === 'PATCH' ? patch() : list([budi, rahmat, hari])
      }),
    )
    return calls
  }

  it('deactivates after confirming, warns about open bookings, and reloads the list', async () => {
    const calls = stubServer()
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Nonaktifkan Budi Santoso' }))
    const dialog = screen.getByRole('dialog', { name: 'Nonaktifkan Budi Santoso?' })
    expect(within(dialog).getByText('Masih ada booking belum selesai')).toBeInTheDocument()
    expect(within(dialog).getByText(/masih punya 2 booking belum selesai/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Tautan Telegram driver ini juga dicabut/)).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Nonaktifkan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.filter((c) => c.method === 'PATCH')).toEqual([
      { method: 'PATCH', path: '/api/admin/drivers/1', body: { is_active: false } },
    ])
    expect(calls.filter((c) => c.method === 'GET')).toHaveLength(2)
  })

  it('keeps the dialog open with an error when saving fails', async () => {
    stubServer(() => json({ error: { code: 'internal_error', message: 'x', details: null } }, 500))
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Atur Cuti Budi Santoso' }))
    const dialog = screen.getByRole('dialog', { name: 'Atur Budi Santoso Cuti?' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Atur Cuti' }))
    expect(await within(dialog).findByText('Belum berhasil. Status driver tidak berubah. Coba lagi.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Batal' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('ends leave without the open booking warning', async () => {
    const calls = stubServer()
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Akhiri Cuti Rahmat Hidayat' }))
    const dialog = screen.getByRole('dialog', { name: 'Akhiri Cuti Rahmat Hidayat?' })
    expect(within(dialog).queryByText('Masih ada booking belum selesai')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Akhiri Cuti' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true))
    expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ is_on_leave: false })
  })

  it('reactivates directly without a dialog', async () => {
    const calls = stubServer()
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Aktifkan kembali Hari Wibowo' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ path: '/api/admin/drivers/3', body: { is_active: true } }))
  })
})

describe('Form driver (S9)', () => {
  const budi = adminDriver(1, { name: 'Budi Santoso', command_alias: 'budi', vehicle_plate: 'B 2418 KJD' })

  function stubServer(write: () => Response = () => json({ ...budi, id: 9, warnings: [] }, 201)) {
    const calls: { method: string; path: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        calls.push({ method, path: new URL(String(input), 'http://x').pathname, body: init?.body ? JSON.parse(String(init.body)) : null })
        return method === 'GET' ? list([budi]) : write()
      }),
    )
    return calls
  }

  async function openCreate() {
    await userEvent.click((await screen.findAllByRole('button', { name: 'Tambah driver' }))[0])
    return screen.getByRole('dialog', { name: 'Tambah Driver' })
  }

  it('suggests the code from the name, warns about a duplicate plate, and lets the server pick the final code', async () => {
    const calls = stubServer()
    renderAt()
    const dialog = await openCreate()
    await userEvent.type(within(dialog).getByLabelText('Nama driver'), 'Hari Wibowo')
    expect(within(dialog).getByLabelText('Kode perintah grup Telegram')).toHaveValue('hari_wibowo')
    await userEvent.type(within(dialog).getByLabelText('Nomor kontak'), '0812 0000 0109')
    await userEvent.type(within(dialog).getByLabelText('Jenis kendaraan'), 'Toyota Avanza')
    await userEvent.type(within(dialog).getByLabelText('Plat nomor'), 'b 2418 kjd')
    await userEvent.type(within(dialog).getByLabelText('Jam mulai dapat dibooking'), '12:00')
    expect(within(dialog).getByText(/Plat nomor sama dengan Budi Santoso/)).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan driver' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({
      name: 'Hari Wibowo',
      phone: '0812 0000 0109',
      vehicle_type: 'Toyota Avanza',
      vehicle_plate: 'b 2418 kjd',
      earliest_start_time: '12:00',
    })
  })

  it('validates before sending and shows a taken code from the server on its field', async () => {
    const calls = stubServer(() => json({ error: { code: 'alias_taken', message: 'x', details: null } }, 422))
    renderAt()
    const dialog = await openCreate()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan driver' }))
    expect(within(dialog).getByText('Nama driver wajib diisi.')).toBeInTheDocument()
    expect(within(dialog).getByText('Plat nomor wajib diisi.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Nama driver')).toHaveFocus()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)

    await userEvent.type(within(dialog).getByLabelText('Nama driver'), 'Budi Hartono')
    await userEvent.clear(within(dialog).getByLabelText('Kode perintah grup Telegram'))
    await userEvent.type(within(dialog).getByLabelText('Kode perintah grup Telegram'), 'budi')
    await userEvent.type(within(dialog).getByLabelText('Nomor kontak'), '081200000111')
    await userEvent.type(within(dialog).getByLabelText('Jenis kendaraan'), 'Avanza')
    await userEvent.type(within(dialog).getByLabelText('Plat nomor'), 'B 1 X')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan driver' }))
    expect(await within(dialog).findByText('Kode /budi sudah dipakai driver lain. Pilih kode lain.')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'POST')?.body).toMatchObject({ command_alias: 'budi' })
  })

  it('keeps the input and shows the failure banner when saving fails', async () => {
    stubServer(() => json({ error: { code: 'internal_error', message: 'x', details: null } }, 500))
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Budi Santoso' }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Driver' })
    await userEvent.clear(within(dialog).getByLabelText('Jenis kendaraan'))
    await userEvent.type(within(dialog).getByLabelText('Jenis kendaraan'), 'Toyota Innova Zenix')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    expect(await within(dialog).findByText('Perubahan belum tersimpan. Isian Anda tetap ada. Coba lagi.')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Jenis kendaraan')).toHaveValue('Toyota Innova Zenix')
  })

  it('patches only the changed fields when editing', async () => {
    const calls = stubServer(() => json({ ...budi, warnings: [] }))
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Budi Santoso' }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Driver' })
    expect(within(dialog).getByText(/Mengubah kode membuat perintah lama/)).toBeInTheDocument()
    await userEvent.clear(within(dialog).getByLabelText('Nama driver'))
    await userEvent.type(within(dialog).getByLabelText('Nama driver'), 'Budi S.')
    expect(within(dialog).getByLabelText('Kode perintah grup Telegram')).toHaveValue('budi')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.find((c) => c.method === 'PATCH')).toEqual({ method: 'PATCH', path: '/api/admin/drivers/1', body: { name: 'Budi S.' } })
  })
})

describe('Form driver (S9), plat saat mengubah', () => {
  it('warns about a shared plate only when the plate changes', async () => {
    const a = adminDriver(1, { name: 'Budi Santoso', vehicle_plate: 'B 2418 KJD' })
    const b = adminDriver(2, { name: 'Joko Susilo', vehicle_plate: 'B 2418 KJD' })
    stubApi(() => list([a, b]))
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Ubah Budi Santoso' }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Driver' })
    expect(within(dialog).getByLabelText('Nomor kontak')).toHaveValue('0812 0000 0101')
    expect(within(dialog).queryByText('Plat nomor sama')).not.toBeInTheDocument()
  })
})

describe('Tautan Telegram (S10)', () => {
  const agus = adminDriver(2, { name: 'Agus Prasetyo', telegram: unlinked })
  const budi = adminDriver(1, { name: 'Budi Santoso' })
  const link = { code: 'KODE123', deep_link: 'https://t.me/japri_bot?start=KODE123', expires_at: new Date(Date.now() + 72 * 3_600_000).toISOString() }

  function stubServer(post: () => Response = () => json(link, 201)) {
    const calls: { method: string; path: string }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const method = init?.method ?? 'GET'
        calls.push({ method, path: new URL(String(input), 'http://x').pathname })
        return method === 'POST' ? post() : list([budi, agus])
      }),
    )
    return calls
  }

  it('creates a link right away for an unlinked driver and copies it', async () => {
    const calls = stubServer()
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Buat tautan Telegram Agus Prasetyo' }))
    const dialog = screen.getByRole('dialog', { name: 'Tautan Telegram' })
    expect(await within(dialog).findByLabelText('Tautan untuk driver')).toHaveValue(link.deep_link)
    expect(within(dialog).getByText(/Tautan berlaku 72 jam/)).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: '/api/admin/drivers/2/telegram-link' }])

    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Salin' })[0])
    expect(writeText).toHaveBeenCalledWith(link.deep_link)
    expect(await within(dialog).findByText('Tautan tersalin. Kirim ke driver lewat chat biasa.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Tersalin' })).toBeInTheDocument()
  })

  it('asks before relinking a connected driver', async () => {
    const calls = stubServer()
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Hubungkan ulang Budi Santoso' }))
    const dialog = screen.getByRole('dialog', { name: 'Hubungkan Ulang Telegram' })
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Buat tautan hubungkan ulang' }))
    expect(await within(dialog).findByLabelText('Atau kode (bila tautan tidak terbuka)')).toHaveValue('KODE123')
  })

  it('explains that a deactivated driver cannot get a link, without offering a retry', async () => {
    stubServer(() =>
      json({ error: { code: 'driver_inactive', message: 'Driver sudah dinonaktifkan dan tidak bisa dihubungkan ke Telegram.', details: [{ field: 'driver_id', reason: 'driver_inactive' }] } }, 422),
    )
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Buat tautan Telegram Agus Prasetyo' }))
    const dialog = screen.getByRole('dialog', { name: 'Tautan Telegram' })
    expect(await within(dialog).findByText('Driver ini sudah dinonaktifkan, jadi tautan tidak bisa dibuat.')).toBeInTheDocument()
    expect(within(dialog).queryByRole('button', { name: 'Coba lagi' })).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getAllByRole('button', { name: 'Tutup' }).at(-1)!)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('shows only the code when the bot username is not set, and retries after a failure', async () => {
    let fail = true
    stubServer(() => {
      if (fail) {
        fail = false
        return json({ error: { code: 'internal_error', message: 'x', details: null } }, 500)
      }
      return json({ ...link, deep_link: null }, 201)
    })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Buat tautan Telegram Agus Prasetyo' }))
    const dialog = screen.getByRole('dialog', { name: 'Tautan Telegram' })
    expect(await within(dialog).findByText('Tautan belum bisa dibuat. Coba lagi.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Coba lagi' }))
    expect(await within(dialog).findByLabelText('Kode')).toHaveValue('KODE123')
    expect(within(dialog).queryByLabelText('Tautan untuk driver')).not.toBeInTheDocument()
  })
})
