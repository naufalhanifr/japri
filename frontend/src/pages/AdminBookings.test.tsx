import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { adminBooking, adminDriver } from '../test-fixtures'
import { ToastProvider } from '../components/Toast'
import { AdminBookings } from './AdminBookings'
import { Riwayat } from './Riwayat'

// Ubah, Batalkan, dan Tandai Selesai ada di halaman Pesanan; Pesan Driver hanya formulir (PRD 19 U15).
vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ state: { status: 'admin', admin: { display_name: 'Alvin' } } }) }))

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
  running?: number[]
  grab?: { configured: boolean; display_name: string | null }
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
      if (url.pathname.endsWith('/dashboard')) return json({ drivers: (routes.running ?? []).map((id) => ({ driver: { id }, state: 'sedang_jalan' })) })
      if (url.pathname === '/api/admin/grab-contact') return json(routes.grab ?? { configured: false, display_name: null })
      if (url.pathname === '/api/admin/drivers') return json({ items: routes.drivers ?? [], summary: { running: 0, standby: 0, on_leave: 0 } })
      if (url.pathname === '/api/admin/divisions') return json({ items: [{ id: 1, name: 'Keuangan' }] })
      if (url.pathname === '/api/admin/employees') return json({ items: [{ id: 1, display_name: 'Sari', npp: '1001', division_id: 1, is_active: true }, { id: 2, display_name: 'Dewi', npp: '1002', division_id: 1, is_active: true }] })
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

// Jam diketik lalu keluar dari isian (PRD 18 T2). "" mengosongkan isian.
async function typeTime(label: string, value: string, container?: HTMLElement) {
  const input = (container ? within(container) : screen).getByLabelText(label)
  await userEvent.clear(input)
  if (value) await userEvent.type(input, value)
  await userEvent.tab()
}

// Pemesan memakai combobox pencarian: ketik, lalu pilih hasilnya.
async function pickRequester(name: string) {
  await userEvent.type(await screen.findByRole('combobox', { name: 'Pemesan' }), name)
  await userEvent.click(await screen.findByRole('option', { name: new RegExp(name) }))
}

const typeLocation = async (value: string, container?: HTMLElement) => {
  const field = (container ? within(container) : screen).getByRole('textbox', { name: 'Lokasi Tujuan' })
  await userEvent.clear(field)
  await userEvent.type(field, value)
}

// Menutup pop up bentrok (PRD 19.2 U21) setelah memastikan isinya.
async function expectClashPopup() {
  const popup = await screen.findByRole('dialog', { name: 'Jadwal Bentrok' })
  expect(popup).toHaveTextContent('Tidak bisa pilih jadwal, driver Budi Santoso sudah dipesan di jadwal yang Anda pilih.')
  await userEvent.click(within(popup).getAllByRole('button', { name: 'Tutup' })[0])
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

const renderList = () => render(
  <MemoryRouter initialEntries={['/riwayat']}>
    <ToastProvider>
      <Riwayat />
    </ToastProvider>
  </MemoryRouter>,
)

// Jam sekarang dikunci pagi hari WIB: jam mulai yang sudah lewat dinonaktifkan, jadi tes tidak boleh bergantung pada jam jalan.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-06T01:00:00Z'))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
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
    await userEvent.click(await screen.findByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    expect(screen.getByText('Pilih driver.')).toBeInTheDocument()
    expect(screen.getByText('Lokasi tujuan wajib diisi.')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Pemesan' })).toHaveFocus()
    expect(calls.posts).toHaveLength(0)
  })

  it('clears a field error as soon as the field is filled, without submitting again (JAPRI-198 R3)', async () => {
    stubApi({ drivers: [budi] })
    renderAt()
    await userEvent.click(await screen.findByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    expect(screen.getByRole('combobox', { name: 'Driver' })).toBeInvalid()
    await choose('Driver', 'Budi Santoso')
    expect(screen.queryByText('Pilih driver.')).not.toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'Driver' })).toBeValid()
  })

  async function fillForm() {
    await choose('Driver', 'Budi Santoso')
    await pickRequester('Sari')
    await choose('Kategori Tujuan', 'Rapat')
    await typeTime('Jam Mulai', '13:00')
    await typeTime('Jam Selesai', '16:00')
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

  it('keeps Kategori Tujuan when the new requester is in the same division (JAPRI-213 F17)', async () => {
    stubApi({ drivers: [budi] })
    renderAt()
    await pickRequester('Sari')
    await choose('Kategori Tujuan', 'Rapat')
    await userEvent.clear(screen.getByRole('combobox', { name: 'Pemesan' }))
    await pickRequester('Dewi')
    expect(screen.getByRole('combobox', { name: 'Kategori Tujuan' })).toHaveValue('Rapat')
  })

  it('previews the message, saves, and resets the form', async () => {
    const calls = stubApi({ drivers: [budi] })
    renderAt()
    await fillForm()
    expect(await screen.findByText('Pemesan: Sari (Keuangan)')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    await waitFor(() => expect(calls.posts).toHaveLength(1))
    expect(calls.posts[0]).toMatchObject({ driver_id: 1, requester_name: 'Sari', division_id: 1, start_time: '13:00', end_time: '16:00', schedule_type: 'per_jam' })
    expect(await screen.findByText('Pesanan dikirim ke Budi Santoso. Menunggu konfirmasi driver.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Lokasi Tujuan' })).toHaveValue('')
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
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    await expectClashPopup()
    expect(calls.posts).toHaveLength(0)
  })

  it('blocks an open-ended booking that runs into a later booking (until 24:00)', async () => {
    const calls = stubApi({ drivers: [budi], overlap: [bogor] })
    renderAt()
    await fillForm()
    await typeTime('Jam Selesai', 'Sampai Selesai')
    expect(await screen.findByText('Driver sudah punya pesanan pada waktu ini.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    await expectClashPopup()
    await waitFor(() => expect(calls.some((url) => url.pathname.endsWith('/overlap-check') && !url.searchParams.has('end_time'))).toBe(true))
  })

  it('blocks a timed booking on an open-ended booking', async () => {
    stubApi({ drivers: [budi], overlap: [adminBooking(7, { end_at: null })] })
    renderAt()
    await fillForm()
    expect(await screen.findByText('Driver sudah punya pesanan pada waktu ini.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    await expectClashPopup()
  })

  it('sends one item per date and puts a server error on its date', async () => {
    const calls = stubApi({
      drivers: [budi],
      create: () => json({ error: { code: 'driver_start_too_early', message: 'x', details: [{ field: 'items.1.start_time', reason: 'driver_start_too_early' }] } }, 422),
    })
    renderAt()
    await choose('Driver', 'Budi Santoso')
    await pickRequester('Sari')
    await choose('Kategori Tujuan', 'Rapat')
    await typeTime('Jam Mulai', '13:00')
    await typeTime('Jam Selesai', '16:00')
    await typeLocation('Bandara Halim')
    await userEvent.click(screen.getByRole('button', { name: 'Tanggal Selesai' }))
    await userEvent.click(screen.getByRole('button', { name: 'Senin, 7 Desember 2026' }))
    const days = screen.getAllByRole('group').filter((g) => g.classList.contains('day-card'))
    expect(days).toHaveLength(2)
    await choose('Driver', 'Budi Santoso', days[1])
    await choose('Kategori Tujuan', 'Rapat', days[1])
    await typeTime('Jam Mulai', '14:00', days[1])
    await typeTime('Jam Selesai', 'Sampai Selesai', days[1])
    await typeLocation('Bandara Soetta', days[1])
    expect(screen.getAllByRole('radio', { name: 'Full Day' })).toHaveLength(2)
    await userEvent.click(screen.getByRole('button', { name: 'Simpan 2 Pesanan' }))
    await waitFor(() => expect(calls.posts).toHaveLength(1))
    expect(calls.posts[0]).toMatchObject({
      requester_employee_id: 1,
      items: [{ date: '2026-12-06', schedule_type: 'per_jam', start_time: '13:00', destination: 'Bandara Halim' }, { date: '2026-12-07', schedule_type: 'per_jam', start_time: '14:00', destination: 'Bandara Soetta' }],
    })
    expect(await within(days[1]).findByText(/lebih awal/)).toBeInTheDocument()
  })

  it('asks before booking a running driver today; Belum sends nothing, Sudah sends', async () => {
    const calls = stubApi({ drivers: [budi, adminDriver(5, { name: 'Dedi' })], running: [1] })
    renderAt()
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    expect(await screen.findByText('Driver sedang dalam perjalanan, apakah Anda sudah konfirmasi ke driver?')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Belum' }))
    expect(calls.posts).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Sudah' }))
    await waitFor(() => expect(calls.posts).toHaveLength(1))
  })

  it('offers the Grab Bisnis contact when every bookable driver is running', async () => {
    stubApi({ drivers: [budi, agus], running: [1], grab: { configured: true, display_name: 'Nadia' } })
    renderAt()
    const link = await screen.findByRole('link', { name: 'Chat Nadia' })
    expect(link).toHaveAttribute('href', '/api/admin/grab-contact/chat')
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Semua Driver Sedang Jalan' })).getAllByRole('button', { name: 'Tutup' })[0])
    expect(screen.queryByRole('link', { name: 'Chat Nadia' })).not.toBeInTheDocument()
  })

  it('names no contact when none is configured', async () => {
    stubApi({ drivers: [budi], running: [1] })
    renderAt()
    expect(await screen.findByText(/silakan hubungi admin untuk permintaan kode Grab Bisnis/)).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: /^Chat/ })).not.toBeInTheDocument()
  })

  it('pops up the weekly category rejection with driver, category, and date', async () => {
    stubApi({
      drivers: [budi],
      create: () => json({ error: { code: 'weekly_category_limit', message: 'x', details: [{ field: 'category_id', driver_name: 'Budi Santoso', category_name: 'Rapat', date: '2026-12-08' }] } }, 409),
    })
    renderAt()
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    const popup = await screen.findByRole('dialog', { name: 'Pesanan Ditolak' })
    expect(popup).toHaveTextContent('Budi Santoso')
    expect(popup).toHaveTextContent('"Rapat" pada Selasa, 8 Desember 2026')
  })

  it('shows the server conflict when another admin saved the same time first', async () => {
    let found: unknown[] = []
    stubApi({ drivers: [budi], overlap: () => found, create: () => ((found = [bogor]), overlapError()) })
    renderAt()
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    await expectClashPopup()
    expect(await screen.findByText('Pesanan Belum Tersimpan')).toBeInTheDocument()
    expect(screen.getByText('Driver sudah punya pesanan pada waktu ini. Pilih jam lain atau driver lain.')).toBeInTheDocument()
    expect(await screen.findByText('12:30 - 14:00 · Kantor Wilayah Bogor')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Lokasi Tujuan' })).toHaveValue('Bandara Soekarno-Hatta')
    expect(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' })).toBeDisabled()

    // Ganti jam: banner hilang dan simpan aktif lagi bila jam baru tidak bentrok.
    found = []
    await typeTime('Jam Mulai', '16:00')
    await typeTime('Jam Selesai', '17:00')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' })).toBeEnabled())
    expect(screen.queryByText('Pesanan Belum Tersimpan')).not.toBeInTheDocument()
  })

  it('keeps the input and shows the failure banner when saving fails', async () => {
    stubApi({ drivers: [budi], create: () => fail() })
    renderAt()
    await choose('Driver', 'Budi Santoso')
    await pickRequester('Sari')
    await choose('Kategori Tujuan', 'Rapat')
    await typeTime('Jam Mulai', '13:00')
    await typeTime('Jam Selesai', '16:00')
    await typeLocation('Bandara Halim')
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
    expect(await screen.findByText('Pesanan belum tersimpan, coba lagi. Isian Anda tetap ada.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Lokasi Tujuan' })).toHaveValue('Bandara Halim')
  })

  it('shows the driver start-time rejection on the time field', async () => {
    stubApi({ drivers: [budi], create: () => json({ error: { code: 'driver_start_too_early', message: 'Terlalu awal' } }, 422) })
    renderAt()
    await fillForm()
    await userEvent.click(screen.getByRole('button', { name: 'Simpan dan Kirim ke Driver' }))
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
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    expect(within(dialog).getByText('Senin, 23 Nov · Budi Santoso')).toBeInTheDocument()
    expect(await within(dialog).findByRole('textbox', { name: 'Lokasi Tujuan' })).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Jam Mulai')).toHaveValue('13:00')

    await typeLocation('Bandara Halim', dialog)
    expect(within(dialog).getByText('Jadwal Diubah')).toBeInTheDocument()
    expect(within(dialog).getByText('Berubah: Tujuan dari Bandara Soekarno-Hatta jadi Bandara Halim')).toBeInTheDocument()
    expect(within(dialog).getByText(/^Pembuat: .+ \(admin\)$/)).toBeInTheDocument()
    expect(within(dialog).queryByText(/Balas \/oke/)).not.toBeInTheDocument()

    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan Perubahan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.patches).toEqual([{ path: '/api/admin/bookings/5', body: { destination: 'Bandara Halim' } }])
  })

  it('asks /oke again in the preview when the time of a Terjadwal booking changes (FR-43)', async () => {
    stubApi({ drivers: [budi], bookings: () => page([{ ...sari, status: 'terjadwal' }]) })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await within(dialog).findByRole('textbox', { name: 'Lokasi Tujuan' })
    expect(within(dialog).queryByText(/Balas \/oke/)).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByLabelText('Jam Mulai'))
    await userEvent.click(await screen.findByRole('option', { name: '14:00' }))
    expect(within(dialog).getByText('Jadwal Diubah, Mohon Konfirmasi')).toBeInTheDocument()
    expect(within(dialog).getByText('Balas /oke untuk menerima jadwal ini, atau /tolak dan alasannya untuk menolak.')).toBeInTheDocument()
  })

  it('does not ask the running-driver question for the booking that makes the driver run (JAPRI-194 B8)', async () => {
    const today = { ...sari, status: 'berjalan', start_at: '2026-12-06T08:00:00+07:00', end_at: '2026-12-06T18:00:00+07:00' }
    const calls = stubApi({ drivers: [budi], running: [1], bookings: () => page([today]) })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await typeLocation('Bandara Halim', dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan Perubahan' }))
    await waitFor(() => expect(calls.patches).toHaveLength(1))
    expect(screen.queryByText(/Driver sedang dalam perjalanan/)).not.toBeInTheDocument()
  })

  it('keeps a driver who went on leave in the form of an existing booking', async () => {
    stubApi({ drivers: [budi], bookings: () => page([{ ...sari, status: 'terjadwal', driver: { id: 9, name: 'Rahmat Hidayat', vehicle_type: 'Avanza', vehicle_plate: 'B 2 X', is_active: true } }]) })
    renderList()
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
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Batalkan pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Batalkan Pesanan?' })
    expect(within(dialog).getByText('10:30 - 13:00 · Bandara Halim')).toBeInTheDocument()
    expect(within(dialog).getByText('Budi Santoso · Pemesan Maya (SDM)')).toBeInTheDocument()
    expect(within(dialog).getByText('Pesanan sedang berjalan')).toBeInTheDocument()
    const before = schedules(calls)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Batalkan Pesanan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.posts).toEqual(['/api/admin/bookings/6/cancel'])
    expect(schedules(calls)).toBe(before + 1)
  })

  it('marks a running booking as done', async () => {
    const calls = stubApi({ bookings: () => page([running]) })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Tandai Selesai pesanan/ }))
    const dialog = screen.getByRole('dialog', { name: 'Tandai Selesai?' })
    expect(within(dialog).getByText('Driver menerima pesan bahwa pesanan ditandai selesai.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Tandai Selesai' }))
    await waitFor(() => expect(calls.posts).toEqual(['/api/admin/bookings/6/complete']))
  })

  it('explains a booking finished elsewhere and reloads the schedule', async () => {
    const calls = stubApi({ bookings: () => page([running]), status: conflict('booking_completed') })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Batalkan pesanan Budi Santoso/ }))
    const before = schedules(calls)
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Batalkan Pesanan' }))
    expect(await screen.findByText('Pesanan sudah Selesai dan tidak bisa dibatalkan. Daftar jadwal sudah dimuat ulang.')).toBeInTheDocument()
    expect(schedules(calls)).toBe(before + 1)
    await userEvent.click(screen.getAllByRole('button', { name: 'Tutup' }).at(-1)!)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('keeps the dialog with a retry message on other failures', async () => {
    stubApi({ bookings: () => page([running]), status: () => fail() })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Tandai Selesai pesanan/ }))
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tandai Selesai' }))
    expect(await screen.findByText('Belum berhasil. Status pesanan tidak berubah. Coba lagi.')).toBeInTheDocument()
  })

  it('tells the admin when the booking being edited was cancelled elsewhere', async () => {
    const future = adminBooking(8, { start_at: '2099-11-23T13:00:00+07:00', end_at: '2099-11-23T16:00:00+07:00', division_id: 1 })
    const calls = stubApi({ drivers: [adminDriver(1, { name: 'Budi Santoso' })], bookings: () => page([future]), update: conflict('booking_cancelled') })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await typeLocation('Bandara Halim', dialog)
    const before = schedules(calls)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan Perubahan' }))
    expect(await within(dialog).findByText('Pesanan ini sudah dibatalkan, jadi perubahan tidak bisa disimpan.')).toBeInTheDocument()
    expect(within(dialog).queryByText(/Coba lagi/)).not.toBeInTheDocument()
    expect(schedules(calls)).toBe(before + 1)
  })

  it('locks the driver of a running booking and shows the server rejection in a pop up (FR-43)', async () => {
    const today = adminBooking(9, { status: 'berjalan', start_at: '2026-12-06T08:00:00+07:00', end_at: '2026-12-06T18:00:00+07:00', division_id: 1 })
    const dedi = adminDriver(5, { name: 'Dedi' })
    const calls = stubApi({ drivers: [adminDriver(1, { name: 'Budi Santoso' }), dedi], bookings: () => page([today]), update: conflict('driver_change_running') })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Driver' }))
    expect(await screen.findByRole('option', { name: /Dedi/ })).toHaveAttribute('aria-disabled', 'true')
    await userEvent.keyboard('{Escape}')
    await typeLocation('Bandara Halim', dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan Perubahan' }))
    expect(await screen.findByRole('dialog', { name: 'Perubahan Ditolak' })).toHaveTextContent('driver_change_running')
    expect(calls.patches).toHaveLength(1)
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
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await typeLocation('Bandara Halim', dialog)
    expect(within(dialog).queryByText('Driver sudah punya pesanan pada waktu ini.')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan Perubahan' }))
    await waitFor(() => expect(calls.patches).toHaveLength(1))
  })

  it('asks about a running driver when editing a booking for today', async () => {
    const today = adminBooking(1, { start_at: '2026-12-06T13:00:00+07:00', end_at: '2026-12-06T15:00:00+07:00' })
    const calls = stubApi({ drivers: [budi], bookings: () => page([today]), running: [1] })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await typeLocation('Bandara Halim', dialog)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan Perubahan' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Belum' }))
    expect(calls.patches).toHaveLength(0)
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan Perubahan' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Sudah' }))
    await waitFor(() => expect(calls.patches).toHaveLength(1))
  })

  it('blocks a new time that overlaps and explains a conflict found while saving', async () => {
    let found: unknown[] = [other]
    const conflict = () =>
      json({ error: { code: 'booking_overlap', message: 'Driver sudah punya pesanan pada waktu ini. Pilih jam lain atau driver lain.', details: [] } }, 409)
    stubApi({ drivers: [budi], bookings: () => page([sari]), overlap: () => found, update: conflict })
    renderList()
    await userEvent.click(await screen.findByRole('button', { name: /^Ubah pesanan Budi Santoso/ }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pesanan' })
    await typeTime('Jam Selesai', '17:30', dialog)
    expect(await within(dialog).findByText('Driver sudah punya pesanan pada waktu ini.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan Perubahan' }))
    await expectClashPopup()
    expect(screen.getByRole('dialog', { name: 'Ubah Pesanan' })).toBeInTheDocument()

    found = []
    await typeTime('Jam Selesai', '17:00', dialog)
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Simpan Perubahan' })).toBeEnabled())
    found = [other]
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan Perubahan' }))
    await expectClashPopup()
    expect(await within(dialog).findByText('Perubahan Belum Tersimpan')).toBeInTheDocument()
    expect(within(dialog).getByText('Driver sudah punya pesanan pada waktu ini. Pilih jam lain atau driver lain.')).toBeInTheDocument()
    expect(await within(dialog).findByText('13:30 - 15:00 · Kantor Pusat Jakarta')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Simpan Perubahan' })).toBeDisabled()
  })
})
