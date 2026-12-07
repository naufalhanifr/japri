import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adminBooking, adminDriver } from '../test-fixtures'
import { ToastProvider } from '../components/Toast'
import { AdminBookings } from './AdminBookings'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const fail = () => json({ error: { code: 'internal_error', message: 'x', details: null } }, 500)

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
      if (url.pathname === '/api/admin/employees') return json({ items: [{ id: 1, display_name: 'Sari', npp: '1001', division_id: 1, is_active: true }] })
      if (url.pathname === '/api/admin/destination-options/category') return json({ items: [{ id: 1, name: 'Rapat' }] })
      if (url.pathname === '/api/admin/bookings/overlap-check') {
        const found = typeof routes.overlap === 'function' ? routes.overlap() : (routes.overlap ?? [])
        return json({ count: found.length, bookings: found })
      }
      if (url.pathname === '/api/admin/bookings') return (routes.bookings ?? (() => json({ items: [], page: 1, page_size: 10, total: 0 })))()
      return (routes.messages ?? (() => json({ items: [], page: 1, page_size: 20, total: 0, failed_count: 0 })))(url)
    }),
  )
  return Object.assign(calls, { posts, patches })
}

// Pilihan (combobox select-only): buka, lalu klik opsi yang namanya diawali teks ini.
async function choose(label: string, option: string, container?: HTMLElement) {
  await userEvent.click(await (container ? within(container) : screen).findByRole('combobox', { name: label }))
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(`^${option}`) }))
}

// Pemesan memakai combobox pencarian: ketik, lalu pilih hasilnya.
async function pickRequester(name: string) {
  await userEvent.type(await screen.findByRole('combobox', { name: 'Pemesan' }), name)
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(name) }))
}

const typeLocation = async (value: string, container?: HTMLElement) => {
  const field = (container ? within(container) : screen).getByRole('textbox', { name: 'Lokasi tujuan' })
  await userEvent.clear(field)
  await userEvent.type(field, value)
}

const page = (items: unknown[]) => json({ items, page: 1, page_size: 10, total: items.length })

function renderAt(url = '/admin/booking') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <ToastProvider>
        <AdminBookings />
      </ToastProvider>
    </MemoryRouter>,
  )
}

// Jam sekarang dikunci pagi hari WIB: jam mulai yang sudah lewat dinonaktifkan, jadi tes tidak boleh bergantung pada jam jalan.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T01:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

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
    expect(await screen.findByText('3 pesanan · urut jam mulai')).toBeInTheDocument()
    const rows = screen.getAllByRole('row').slice(1)
    expect(within(rows[0]).getAllByRole('button').map((b) => b.getAttribute('aria-label')?.split(' ')[0])).toEqual(['Detail'])
    expect(within(rows[1]).getAllByRole('button').map((b) => b.getAttribute('aria-label')?.split(' ')[0])).toEqual(['Detail', 'Ubah', 'Batalkan', 'Tandai'])
    expect(within(rows[1]).getByText('Melewati Jam Selesai')).toBeInTheDocument()
    expect(within(rows[2]).getAllByRole('button').map((b) => b.getAttribute('aria-label')?.split(' ')[0])).toEqual(['Detail'])
  })

  it('asks for the first page of ten, newest first, and shows the empty state', async () => {
    const calls = stubApi({})
    renderAt()
    expect(await screen.findByText('Belum Ada Jadwal Hari Ini')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Jadwal Hari Ini' })).toBeInTheDocument()
    const query = calls.find((c) => c.pathname === '/api/admin/bookings')!.searchParams
    expect([query.get('page'), query.get('page_size'), query.get('order'), query.get('date')]).toEqual(['1', '10', 'desc', null])
    expect(screen.queryByRole('button', { name: /tanggal/i })).not.toBeInTheDocument()
  })

  it('pages through the schedule with numbered pagination', async () => {
    const calls = stubApi({
      bookings: () => json({ items: [adminBooking(1)], page: 1, page_size: 10, total: 23 }),
    })
    renderAt()
    expect(await screen.findByText('Menampilkan 1-1 dari 23 pesanan')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Halaman 3' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Halaman 3' }))
    await waitFor(() => expect(calls.filter((c) => c.pathname === '/api/admin/bookings').some((c) => c.searchParams.get('page') === '3')).toBe(true))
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
    expect(await screen.findByText('Jadwal Belum Bisa Dimuat')).toBeInTheDocument()
    await userEvent.click(screen.getAllByRole('button', { name: 'Coba lagi' })[0])
    expect(await screen.findByText('1 pesanan · urut jam mulai')).toBeInTheDocument()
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
    expect(await screen.findByText('Belum Ada Driver Aktif')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Ke Kelola Driver' })).toHaveAttribute('href', '/admin/driver')
  })

  it('offers only active drivers not on leave and warns about an unlinked driver', async () => {
    stubApi({ drivers: [budi, agus, rahmat, hari] })
    renderAt()
    await userEvent.click(await screen.findByRole('combobox', { name: 'Driver' }))
    const options = screen.getAllByRole('option')
    expect(options.map((o) => o.textContent)).toEqual(['Budi SantosoToyota Avanza', 'Agus PrasetyoToyota AvanzaBelum terhubung'])
    expect(screen.getByText('Hanya driver Aktif, tidak Cuti, dan sudah terhubung ke Telegram.')).toBeInTheDocument()
    // Driver yang belum terhubung tidak bisa dipilih, karena konfirmasi tidak akan sampai.
    expect(options[1]).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(options[1])
    expect(screen.getByRole('combobox', { name: 'Driver' })).not.toHaveTextContent('Agus Prasetyo')
  })

  it('shows required field errors from S5 without sending', async () => {
    const calls = stubApi({ drivers: [budi] })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Simpan dan kirim ke driver' }))
    expect(screen.getByText('Pilih driver.')).toBeInTheDocument()
    expect(screen.getByText('Lokasi tujuan wajib diisi.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Driver' })).toHaveFocus()
    expect(calls.posts).toHaveLength(0)
  })

  async function fillForm() {
    await choose('Driver', 'Budi Santoso')
    await pickRequester('Sari')
    await choose('Kategori tujuan', 'Rapat')
    await choose('Jam mulai', '13:00')
    await choose('Jam selesai (opsional)', '16:00')
    await typeLocation('Bandara Soekarno-Hatta')
  }
  const bogor = adminBooking(7, { destination: 'Kantor Wilayah Bogor', start_at: '2026-11-24T12:30:00+07:00', end_at: '2026-11-24T14:00:00+07:00' })
  const overlapError = () =>
    json(
      {
        error: {
          code: 'booking_overlap',
          message: 'Driver sudah punya pesanan pada waktu ini. Pilih jam lain atau driver lain.',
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
    expect(await screen.findByText('Pesanan dikirim ke Budi Santoso. Menunggu konfirmasi driver.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Lokasi tujuan' })).toHaveValue('')
    expect(screen.getByRole('combobox', { name: 'Driver' })).toHaveTextContent('Budi Santoso')
  })

  it('blocks saving while the driver already has a booking at that time (FR-4)', async () => {
    const pending = adminBooking(8, { status: 'menunggu_konfirmasi', destination: 'Bandara Halim', start_at: '2026-11-24T10:30:00+07:00', end_at: '2026-11-24T13:30:00+07:00' })
    const calls = stubApi({ drivers: [budi], overlap: [pending, bogor] })
    renderAt()
    await fillForm()
    expect(await screen.findByText('Driver sudah punya pesanan pada waktu ini.')).toBeInTheDocument()
    expect(screen.getByText('10:30 - 13:30 · Bandara Halim · Menunggu konfirmasi')).toBeInTheDocument()
    expect(screen.getByText('12:30 - 14:00 · Kantor Wilayah Bogor')).toBeInTheDocument()
    expect(screen.getByText('Pilih jam lain atau driver lain.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' })).toBeDisabled()
    expect(calls.posts).toHaveLength(0)
  })

  it('allows an open-ended booking even when a timed booking exists', async () => {
    stubApi({ drivers: [budi], overlap: [bogor] })
    renderAt()
    await fillForm()
    await screen.findByText('Driver sudah punya pesanan pada waktu ini.')
    await choose('Jam selesai (opsional)', 'Sampai Selesai')
    expect(screen.queryByText('Driver sudah punya pesanan pada waktu ini.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' })).toBeEnabled()
  })

  it('does not block a timed booking on an open-ended booking', async () => {
    const calls = stubApi({ drivers: [budi], overlap: [adminBooking(7, { end_at: null })] })
    renderAt()
    await fillForm()
    await waitFor(() => expect(calls.some((url) => url.pathname.endsWith('/overlap-check'))).toBe(true))
    expect(screen.queryByText('Driver sudah punya pesanan pada waktu ini.')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' })).toBeEnabled()
  })

  it('shows the server conflict when another admin saved the same time first', async () => {
    let found: unknown[] = []
    stubApi({ drivers: [budi], overlap: () => found, create: () => ((found = [bogor]), overlapError()) })
    renderAt()
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' }))
    expect(await screen.findByText('Pesanan belum tersimpan')).toBeInTheDocument()
    expect(screen.getByText('Driver sudah punya pesanan pada waktu ini. Pilih jam lain atau driver lain.')).toBeInTheDocument()
    expect(await screen.findByText('12:30 - 14:00 · Kantor Wilayah Bogor')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Lokasi tujuan' })).toHaveValue('Bandara Soekarno-Hatta')
    expect(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' })).toBeDisabled()

    // Ganti jam: banner hilang dan simpan aktif lagi bila jam baru tidak bentrok.
    found = []
    await choose('Jam mulai', '16:00')
    await choose('Jam selesai (opsional)', '17:00')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' })).toBeEnabled())
    expect(screen.queryByText('Pesanan belum tersimpan')).not.toBeInTheDocument()
  })

  it('keeps the input and shows the failure banner when saving fails', async () => {
    stubApi({ drivers: [budi], create: () => fail() })
    renderAt()
    await choose('Driver', 'Budi Santoso')
    await pickRequester('Sari')
    await choose('Kategori tujuan', 'Rapat')
    await choose('Jam mulai', '13:00')
    await choose('Jam selesai (opsional)', '16:00')
    await typeLocation('Bandara Halim')
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' }))
    expect(await screen.findByText('Pesanan belum tersimpan, coba lagi. Isian Anda tetap ada.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Lokasi tujuan' })).toHaveValue('Bandara Halim')
  })

  it('menonaktifkan jam mulai yang sudah lewat untuk hari ini', async () => {
    stubApi({ drivers: [budi] })
    renderAt()
    await userEvent.click(await screen.findByRole('combobox', { name: 'Jam mulai' }))
    expect(screen.getByRole('option', { name: '07:45' })).toHaveAttribute('aria-disabled', 'true')
    expect(screen.getByRole('option', { name: '08:15' })).not.toHaveAttribute('aria-disabled')
  })

  it('shows the driver start-time rejection on the time field', async () => {
    stubApi({ drivers: [budi], create: () => json({ error: { code: 'driver_start_too_early', message: 'Terlalu awal' } }, 422) })
    renderAt()
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan kirim ke driver' }))
    expect(await screen.findByText('Jam mulai lebih awal dari jam tersedia driver.')).toBeInTheDocument()
  })
})

describe('Ubah pesanan (S6)', () => {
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
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    expect(within(dialog).getByText('Senin, 23 Nov · Budi Santoso')).toBeInTheDocument()
    expect(await within(dialog).findByRole('textbox', { name: 'Lokasi tujuan' })).toBeInTheDocument()
    expect(within(dialog).getByRole('combobox', { name: 'Jam mulai' })).toHaveTextContent('13:00')

    await typeLocation('Bandara Halim', dialog)
    expect(within(dialog).getByText('Jadwal diubah')).toBeInTheDocument()
    expect(within(dialog).getByText('Berubah: Tujuan')).toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.patches).toEqual([{ path: '/api/admin/bookings/5', body: { destination: 'Bandara Halim' } }])
  })

  it('keeps a driver who went on leave in the form of an existing booking', async () => {
    stubApi({ drivers: [budi], bookings: () => page([{ ...sari, status: 'terjadwal', driver: { id: 9, name: 'Rahmat Hidayat', vehicle_type: 'Avanza', vehicle_plate: 'B 2 X', is_active: true } }]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Rahmat Hidayat/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    expect(within(dialog).getByRole('combobox', { name: 'Driver' })).toHaveTextContent('Rahmat Hidayat')
  })
})

describe('Batalkan dan Tandai selesai (S7)', () => {
  const running = adminBooking(6, { status: 'berjalan', destination: 'Bandara Halim', requester_name: 'Maya', division: 'SDM', start_at: '2026-11-24T10:30:00+07:00', end_at: '2026-11-24T13:00:00+07:00' })
  const conflict = (code: string) => () => json({ error: { code, message: code, details: null } }, 409)
  const schedules = (calls: URL[]) => calls.filter((c) => c.pathname === '/api/admin/bookings').length

  it('cancels a running booking after warning that the driver is told now', async () => {
    const calls = stubApi({ bookings: () => page([running]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Batalkan pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Batalkan Pesanan?' })
    expect(within(dialog).getByText('10:30 - 13:00 · Bandara Halim')).toBeInTheDocument()
    expect(within(dialog).getByText('Budi Santoso · Pemesan Maya (SDM)')).toBeInTheDocument()
    expect(within(dialog).getByText('Pesanan sedang berjalan')).toBeInTheDocument()
    const before = schedules(calls)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Batalkan pesanan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.posts).toEqual(['/api/admin/bookings/6/cancel'])
    expect(schedules(calls)).toBe(before + 1)
  })

  it('marks a running booking as done', async () => {
    const calls = stubApi({ bookings: () => page([running]) })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Tandai selesai pesanan/ }))
    const dialog = screen.getByRole('dialog', { name: 'Tandai Selesai?' })
    expect(within(dialog).getByText('Driver menerima pesan bahwa pesanan ditandai selesai oleh admin.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Tandai selesai' }))
    await waitFor(() => expect(calls.posts).toEqual(['/api/admin/bookings/6/complete']))
  })

  it('explains a booking finished elsewhere and reloads the schedule', async () => {
    const calls = stubApi({ bookings: () => page([running]), status: conflict('booking_completed') })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Batalkan pesanan Budi Santoso/ }))
    const before = schedules(calls)
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Batalkan pesanan' }))
    expect(await screen.findByText('Pesanan sudah Selesai dan tidak bisa dibatalkan. Daftar jadwal sudah dimuat ulang.')).toBeInTheDocument()
    expect(schedules(calls)).toBe(before + 1)
    await userEvent.click(screen.getAllByRole('button', { name: 'Tutup' }).at(-1)!)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the dialog with a retry message on other failures', async () => {
    stubApi({ bookings: () => page([running]), status: () => fail() })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Tandai selesai pesanan/ }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tandai selesai' }))
    expect(await screen.findByText('Belum berhasil. Status pesanan tidak berubah. Coba lagi.')).toBeInTheDocument()
  })

  it('tells the admin when the booking being edited was cancelled elsewhere', async () => {
    const future = adminBooking(8, { start_at: '2099-11-23T13:00:00+07:00', end_at: '2099-11-23T16:00:00+07:00', division_id: 1 })
    const calls = stubApi({ drivers: [adminDriver(1, { name: 'Budi Santoso' })], bookings: () => page([future]), update: conflict('booking_cancelled') })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await typeLocation('Bandara Halim', dialog)
    const before = schedules(calls)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    expect(await within(dialog).findByText('Pesanan ini sudah dibatalkan, jadi perubahan tidak bisa disimpan.')).toBeInTheDocument()
    expect(within(dialog).queryByText(/Coba lagi/)).not.toBeInTheDocument()
    expect(schedules(calls)).toBe(before + 1)
  })
})

describe('Ubah pesanan dan bentrok (S6)', () => {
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
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await typeLocation('Bandara Halim', dialog)
    expect(within(dialog).queryByText('Driver sudah punya pesanan pada waktu ini.')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    await waitFor(() => expect(calls.patches).toHaveLength(1))
  })

  it('blocks a new time that overlaps and explains a conflict found while saving', async () => {
    let found: unknown[] = [other]
    const conflict = () =>
      json({ error: { code: 'booking_overlap', message: 'Driver sudah punya pesanan pada waktu ini. Pilih jam lain atau driver lain.', details: [] } }, 409)
    stubApi({ drivers: [budi], bookings: () => page([sari]), overlap: () => found, update: conflict })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Jam selesai (opsional)' }))
    await userEvent.click(screen.getByRole('option', { name: '17:30' }))
    expect(await within(dialog).findByText('Driver sudah punya pesanan pada waktu ini.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Simpan perubahan' })).toBeDisabled()

    found = []
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Jam selesai (opsional)' }))
    await userEvent.click(screen.getByRole('option', { name: '17:00' }))
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Simpan perubahan' })).toBeEnabled())
    found = [other]
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    expect(await within(dialog).findByText('Perubahan belum tersimpan')).toBeInTheDocument()
    expect(within(dialog).getByText('Driver sudah punya pesanan pada waktu ini. Pilih jam lain atau driver lain.')).toBeInTheDocument()
    expect(await within(dialog).findByText('13:30 - 15:00 · Kantor Pusat Jakarta')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Simpan perubahan' })).toBeDisabled()
  })
})
