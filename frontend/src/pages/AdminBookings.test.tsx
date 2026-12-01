import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TelegramMessage } from '../api/types'
import { adminBooking, adminDriver } from '../test-fixtures'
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

function stubApi(routes: {
  bookings?: () => Response
  messages?: (url: URL) => Response
  drivers?: unknown[]
  overlap?: unknown[] | (() => unknown[])
  create?: (body: unknown) => Response
  update?: () => Response
  status?: (path: string) => Response
}) {
  const calls: URL[] = []
  const posts: unknown[] = []
  const patches: { path: string; body: unknown }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input), 'http://x')
      calls.push(url)
      if (init?.method === 'PATCH') {
        patches.push({ path: url.pathname, body: JSON.parse(String(init.body)) })
        return (routes.update ?? (() => json({ booking: adminBooking(1), warnings: [], telegram: null })))()
      }
      if (init?.method === 'POST' && /\/(cancel|complete)$/.test(url.pathname)) {
        posts.push(url.pathname)
        return (routes.status ?? (() => json(adminBooking(1))))(url.pathname)
      }
      if (init?.method === 'POST') {
        const body = JSON.parse(String(init.body))
        posts.push(body)
        return (routes.create ?? (() => json({ booking: adminBooking(99), warnings: [], telegram: null }, 201)))(body)
      }
      if (url.pathname === '/api/admin/drivers') return json({ items: routes.drivers ?? [], summary: { running: 0, standby: 0, on_leave: 0 } })
      if (url.pathname === '/api/admin/divisions') return json({ items: [{ id: 1, name: 'Keuangan' }] })
      if (url.pathname === '/api/admin/bookings/overlap-check') {
        const found = typeof routes.overlap === 'function' ? routes.overlap() : (routes.overlap ?? [])
        return json({ count: found.length, bookings: found })
      }
      if (url.pathname === '/api/admin/bookings') return (routes.bookings ?? (() => json({ items: [], page: 1, page_size: 100, total: 0 })))()
      return (routes.messages ?? (() => json({ items: [], page: 1, page_size: 20, total: 0, failed_count: 0 })))(url)
    }),
  )
  return Object.assign(calls, { posts, patches })
}

// Pilihan (combobox select-only): buka, lalu klik opsi yang namanya diawali teks ini.
async function choose(label: string, option: string) {
  await userEvent.click(await screen.findByRole('combobox', { name: label }))
  await userEvent.click(screen.getByRole('option', { name: new RegExp(`^${option}`) }))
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

describe('Form booking (S5)', () => {
  const budi = adminDriver(1, { name: 'Budi Santoso' })
  const agus = adminDriver(2, { name: 'Agus Prasetyo', telegram: { linked: false, linked_at: null, display_name: null, username: null } })
  const rahmat = adminDriver(3, { name: 'Rahmat Hidayat', is_on_leave: true })
  const hari = adminDriver(4, { name: 'Hari Wibowo', is_active: false })

  it('tells the admin to add a driver when no driver can be booked', async () => {
    stubApi({ drivers: [rahmat, hari] })
    renderAt()
    expect(await screen.findByText('Belum ada driver aktif')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ke Kelola driver' })).toHaveAttribute('href', '/admin/driver')
  })

  it('offers only active drivers not on leave and warns about an unlinked driver', async () => {
    stubApi({ drivers: [budi, agus, rahmat, hari] })
    renderAt()
    await userEvent.click(await screen.findByRole('combobox', { name: 'Driver' }))
    const options = screen.getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['Budi SantosoToyota Avanza', 'Agus PrasetyoToyota AvanzaBelum terhubung'])
    expect(screen.getByText('Hanya driver Aktif dan tidak Cuti.')).toBeInTheDocument()
    await userEvent.click(options[1])
    expect(screen.getByText('Driver belum terhubung ke Telegram')).toBeInTheDocument()
  })

  it('shows required field errors from S5 without sending', async () => {
    const calls = stubApi({ drivers: [budi] })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Simpan dan kirim ke driver' }))
    expect(screen.getByText('Pilih driver.')).toBeInTheDocument()
    expect(screen.getByText('Tujuan wajib diisi.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Driver' })).toHaveFocus()
    expect(calls.posts).toHaveLength(0)
  })

  async function fillForm() {
    await choose('Driver', 'Budi Santoso')
    await userEvent.type(screen.getByLabelText('Pemesan'), 'Sari')
    await choose('Divisi', 'Keuangan')
    fireEvent.change(screen.getByLabelText('Jam mulai'), { target: { value: '13:00' } })
    fireEvent.change(screen.getByLabelText('Jam selesai'), { target: { value: '16:00' } })
    await userEvent.type(screen.getByLabelText('Tujuan'), 'Bandara Soekarno-Hatta')
  }
  const bogor = adminBooking(7, { destination: 'Kantor Wilayah Bogor', start_at: '2026-11-24T12:30:00+07:00', end_at: '2026-11-24T14:00:00+07:00' })
  const overlapError = () =>
    json(
      {
        error: {
          code: 'booking_overlap',
          message: 'Driver sudah punya booking pada waktu ini. Pilih jam lain atau driver lain.',
          details: [{ field: 'start_time', reason: 'booking_overlap', booking_id: 7 }],
        },
      },
      409,
    )

  it('previews the message, saves, and refreshes the schedule', async () => {
    const calls = stubApi({ drivers: [budi] })
    renderAt()
    await fillForm()
    expect(await screen.findByText('Pemesan: Sari (Keuangan)')).toBeInTheDocument()

    const schedulesBefore = calls.filter((c) => c.pathname === '/api/admin/bookings').length
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' }))
    await waitFor(() => expect(calls.posts).toHaveLength(1))
    expect(calls.posts[0]).toMatchObject({ driver_id: 1, requester_name: 'Sari', division_id: 1, start_time: '13:00', end_time: '16:00', schedule_type: 'per_jam' })
    await waitFor(() => expect(calls.filter((c) => c.pathname === '/api/admin/bookings').length).toBe(schedulesBefore + 2)) // POST simpan, lalu satu GET muat ulang
    expect(screen.getByLabelText('Tujuan')).toHaveValue('')
    expect(screen.getByRole('combobox', { name: 'Driver' })).toHaveTextContent('Budi Santoso')
  })

  it('blocks saving while the driver already has a booking at that time (FR-4)', async () => {
    const pending = adminBooking(8, { status: 'menunggu_konfirmasi', destination: 'Bandara Halim', start_at: '2026-11-24T10:30:00+07:00', end_at: '2026-11-24T13:30:00+07:00' })
    const calls = stubApi({ drivers: [budi], overlap: [pending, bogor] })
    renderAt()
    await fillForm()
    expect(await screen.findByText('Driver sudah punya booking pada waktu ini.')).toBeInTheDocument()
    expect(screen.getByText('10:30-13:30 · Bandara Halim · Menunggu konfirmasi')).toBeInTheDocument()
    expect(screen.getByText('12:30-14:00 · Kantor Wilayah Bogor')).toBeInTheDocument()
    expect(screen.getByText('Pilih jam lain atau driver lain.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' })).toBeDisabled()
    expect(calls.posts).toHaveLength(0)
  })

  it('shows the server conflict when another admin saved the same time first', async () => {
    let found: unknown[] = []
    stubApi({ drivers: [budi], overlap: () => found, create: () => ((found = [bogor]), overlapError()) })
    renderAt()
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' }))
    expect(await screen.findByText('Booking belum tersimpan')).toBeInTheDocument()
    expect(screen.getByText('Driver sudah punya booking pada waktu ini. Pilih jam lain atau driver lain.')).toBeInTheDocument()
    expect(await screen.findByText('12:30-14:00 · Kantor Wilayah Bogor')).toBeInTheDocument()
    expect(screen.getByLabelText('Tujuan')).toHaveValue('Bandara Soekarno-Hatta')
    expect(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' })).toBeDisabled()

    // Ganti jam: banner hilang dan simpan aktif lagi bila jam baru tidak bentrok.
    found = []
    fireEvent.change(screen.getByLabelText('Jam mulai'), { target: { value: '16:00' } })
    fireEvent.change(screen.getByLabelText('Jam selesai'), { target: { value: '17:00' } })
    await waitFor(() => expect(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' })).toBeEnabled())
    expect(screen.queryByText('Booking belum tersimpan')).not.toBeInTheDocument()
  })

  it('keeps the input and shows the failure banner when saving fails', async () => {
    stubApi({ drivers: [budi], create: () => fail() })
    renderAt()
    await choose('Driver', 'Budi Santoso')
    await userEvent.type(screen.getByLabelText('Pemesan'), 'Sari')
    await choose('Divisi', 'Keuangan')
    fireEvent.change(screen.getByLabelText('Jam mulai'), { target: { value: '13:00' } })
    fireEvent.change(screen.getByLabelText('Jam selesai'), { target: { value: '16:00' } })
    await userEvent.type(screen.getByLabelText('Tujuan'), 'Bandara')
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' }))
    expect(await screen.findByText('Booking belum tersimpan, coba lagi. Isian Anda tetap ada.')).toBeInTheDocument()
    expect(screen.getByLabelText('Tujuan')).toHaveValue('Bandara')
  })
})

describe('Ubah booking (S6)', () => {
  const budi = adminDriver(1, { name: 'Budi Santoso' })
  const sari = adminBooking(5, {
    driver: { id: 1, name: 'Budi Santoso', vehicle_type: 'Toyota Innova', vehicle_plate: 'B 1 X', is_active: true },
    requester_name: 'Sari',
    division_id: 1,
    destination: 'Bandara Soekarno-Hatta',
    start_at: '2099-11-23T13:00:00+07:00',
    end_at: '2099-11-23T16:00:00+07:00',
  })

  it('opens the filled form, previews the change, and patches only what changed', async () => {
    const calls = stubApi({ drivers: [budi], bookings: () => page([sari]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah booking Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah booking' })
    expect(within(dialog).getByText('Senin, 23 Nov · Budi Santoso')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Tujuan')).toHaveValue('Bandara Soekarno-Hatta')
    expect(within(dialog).getByLabelText('Jam mulai')).toHaveValue('13:00')

    await userEvent.clear(within(dialog).getByLabelText('Tujuan'))
    await userEvent.type(within(dialog).getByLabelText('Tujuan'), 'Bandara Halim')
    expect(within(dialog).getByText('Jadwal diubah')).toBeInTheDocument()
    expect(within(dialog).getByText('Berubah: Tujuan')).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.patches).toEqual([{ path: '/api/admin/bookings/5', body: { destination: 'Bandara Halim' } }])
  })

  it('warns that a finished booking stays finished and keeps a driver who went on leave', async () => {
    stubApi({ drivers: [budi], bookings: () => page([{ ...sari, status: 'selesai', driver: { id: 9, name: 'Rahmat Hidayat', vehicle_type: 'Avanza', vehicle_plate: 'B 2 X', is_active: true } }]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah booking Rahmat Hidayat/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah booking' })
    expect(within(dialog).getByText('Booking ini sudah Selesai. Perubahan tetap dikirim ke driver.')).toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: 'Driver' })).toHaveTextContent('Rahmat Hidayat')
    expect(within(dialog).getByText('Booking selesai diperbarui')).toBeInTheDocument()
  })
})

describe('Batalkan dan Tandai selesai (S7)', () => {
  const running = adminBooking(6, { status: 'berjalan', destination: 'Bandara Halim', requester_name: 'Maya', division: 'SDM', start_at: '2026-11-24T10:30:00+07:00', end_at: '2026-11-24T13:00:00+07:00' })
  const conflict = (code: string) => () => json({ error: { code, message: code, details: null } }, 409)
  const schedules = (calls: URL[]) => calls.filter((c) => c.pathname === '/api/admin/bookings').length

  it('cancels a running booking after warning that the driver is told now', async () => {
    const calls = stubApi({ bookings: () => page([running]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Batalkan booking Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Batalkan booking?' })
    expect(within(dialog).getByText('10:30-13:00 · Bandara Halim')).toBeInTheDocument()
    expect(within(dialog).getByText('Budi Santoso · Pemesan Maya (SDM)')).toBeInTheDocument()
    expect(within(dialog).getByText('Booking sedang berjalan')).toBeInTheDocument()
    const before = schedules(calls)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Batalkan booking' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.posts).toEqual(['/api/admin/bookings/6/cancel'])
    expect(schedules(calls)).toBe(before + 1)
  })

  it('marks a running booking as done', async () => {
    const calls = stubApi({ bookings: () => page([running]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Tandai selesai booking/ }))
    const dialog = screen.getByRole('dialog', { name: 'Tandai selesai?' })
    expect(within(dialog).getByText('Driver menerima pesan bahwa booking ditandai selesai oleh admin.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Tandai selesai' }))
    await waitFor(() => expect(calls.posts).toEqual(['/api/admin/bookings/6/complete']))
  })

  it('explains a booking finished elsewhere and reloads the schedule', async () => {
    const calls = stubApi({ bookings: () => page([running]), status: conflict('booking_completed') })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Batalkan booking Budi Santoso/ }))
    const before = schedules(calls)
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Batalkan booking' }))
    expect(await screen.findByText('Booking sudah Selesai dan tidak bisa dibatalkan. Daftar jadwal sudah dimuat ulang.')).toBeInTheDocument()
    expect(schedules(calls)).toBe(before + 1)
    await userEvent.click(screen.getAllByRole('button', { name: 'Tutup' }).at(-1)!)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the dialog with a retry message on other failures', async () => {
    stubApi({ bookings: () => page([running]), status: () => fail() })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Tandai selesai booking/ }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tandai selesai' }))
    expect(await screen.findByText('Belum berhasil. Status booking tidak berubah. Coba lagi.')).toBeInTheDocument()
  })

  it('tells the admin when the booking being edited was cancelled elsewhere', async () => {
    const future = adminBooking(8, { start_at: '2099-11-23T13:00:00+07:00', end_at: '2099-11-23T16:00:00+07:00', division_id: 1 })
    const calls = stubApi({ drivers: [adminDriver(1, { name: 'Budi Santoso' })], bookings: () => page([future]), update: conflict('booking_cancelled') })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah booking Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah booking' })
    await userEvent.clear(within(dialog).getByLabelText('Tujuan'))
    await userEvent.type(within(dialog).getByLabelText('Tujuan'), 'Halim')
    const before = schedules(calls)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    expect(await within(dialog).findByText('Booking ini sudah dibatalkan, jadi perubahan tidak bisa disimpan.')).toBeInTheDocument()
    expect(within(dialog).queryByText(/Coba lagi/)).not.toBeInTheDocument()
    expect(schedules(calls)).toBe(before + 1)
  })
})

describe('Ubah booking dan bentrok (S6)', () => {
  const budi = adminDriver(1, { name: 'Budi Santoso' })
  const sari = adminBooking(5, {
    driver: { id: 1, name: 'Budi Santoso', vehicle_type: 'Toyota Innova', vehicle_plate: 'B 1 X', is_active: true },
    division_id: 1,
    destination: 'Bandara Soekarno-Hatta',
    start_at: '2099-11-23T13:00:00+07:00',
    end_at: '2099-11-23T16:00:00+07:00',
  })
  const other = adminBooking(7, { destination: 'Kantor Pusat Jakarta', start_at: '2099-11-23T13:30:00+07:00', end_at: '2099-11-23T15:00:00+07:00' })

  it('does not block changes that keep the driver and schedule', async () => {
    const calls = stubApi({ drivers: [budi], bookings: () => page([sari]), overlap: [other] })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah booking Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah booking' })
    await userEvent.clear(within(dialog).getByLabelText('Tujuan'))
    await userEvent.type(within(dialog).getByLabelText('Tujuan'), 'Bandara Halim')
    expect(within(dialog).queryByText('Driver sudah punya booking pada waktu ini.')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    await waitFor(() => expect(calls.patches).toHaveLength(1))
  })

  it('blocks a new time that overlaps and explains a conflict found while saving', async () => {
    let found: unknown[] = [other]
    const conflict = () =>
      json({ error: { code: 'booking_overlap', message: 'Driver sudah punya booking pada waktu ini. Pilih jam lain atau driver lain.', details: [] } }, 409)
    stubApi({ drivers: [budi], bookings: () => page([sari]), overlap: () => found, update: conflict })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah booking Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah booking' })
    fireEvent.change(within(dialog).getByLabelText('Jam selesai'), { target: { value: '17:30' } })
    expect(await within(dialog).findByText('Driver sudah punya booking pada waktu ini.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Simpan perubahan' })).toBeDisabled()

    found = []
    fireEvent.change(within(dialog).getByLabelText('Jam selesai'), { target: { value: '17:00' } })
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Simpan perubahan' })).toBeEnabled())
    found = [other]
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    expect(await within(dialog).findByText('Perubahan belum tersimpan')).toBeInTheDocument()
    expect(within(dialog).getByText('Driver sudah punya booking pada waktu ini. Pilih jam lain atau driver lain.')).toBeInTheDocument()
    expect(await within(dialog).findByText('13:30-15:00 · Kantor Pusat Jakarta')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Simpan perubahan' })).toBeDisabled()
  })
})
