import { useMemo, useState, type FormEvent } from 'react'
import { Navigate } from 'react-router-dom'
import type { DestinationOption } from '../api/admin'
import { employeeRequest } from '../api/employee'
import { ApiError } from '../api/client'
import type { AdminBooking, AdminBookingsPage } from '../api/types'
import { useAuth } from '../auth/AuthContext'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { Pagination } from '../components/Pagination'
import { useResource } from '../hooks/useResource'
import { bookingTimeLabel } from '../lib/format'
import { todayWib } from '../lib/date'
import { defaultWindow } from '../lib/historyQuery'

interface EmployeeDriver { id: number; name: string; phone: string; vehicle_type: string; vehicle_plate: string }

export function EmployeeBookings({ history = false, schedule = false }: { history?: boolean; schedule?: boolean }) {
  const { state } = useAuth()
  if (state.status === 'loading') return <main id="main" className="page" aria-busy="true" />
  if (state.status !== 'employee') return <Navigate to="/login" replace />
  if (state.employee.must_change_password) return <Navigate to="/ganti-sandi" replace />
  return <EmployeeContent employeeId={state.employee.id} employeeName={state.employee.display_name} history={history} schedule={schedule} />
}

function EmployeeContent({ employeeId, employeeName, history, schedule }: { employeeId: number; employeeName: string; history: boolean; schedule: boolean }) {
  const today = useMemo(() => todayWib(), [])
  const [page, setPage] = useState(1)
  const [from, setFrom] = useState(() => defaultWindow(today).from)
  const [to, setTo] = useState(() => defaultWindow(today).to)
  const [status, setStatus] = useState('')
  const [driver, setDriver] = useState('')
  const [category, setCategory] = useState('')
  const [location, setLocation] = useState('')
  const [newCategory, setNewCategory] = useState('')
  const [newLocation, setNewLocation] = useState('')
  const [date, setDate] = useState(today)
  const [scheduleType, setScheduleType] = useState<'per_jam' | 'full_day'>('per_jam')
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [notes, setNotes] = useState('')
  const [editing, setEditing] = useState<AdminBooking | null>(null)
  const [cancelId, setCancelId] = useState<number | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const drivers = useResource('employee-drivers', (signal) => employeeRequest<{ items: EmployeeDriver[] }>('/drivers', { signal }))
  const division = useResource('employee-division', (signal) => employeeRequest<{ items: { id: number; name: string }[] }>('/divisions', { signal }))
  const categories = useResource('employee-categories', (signal) => employeeRequest<{ items: DestinationOption[] }>('/destination-options/category', { signal }))
  const locations = useResource('employee-locations', (signal) => employeeRequest<{ items: DestinationOption[] }>('/destination-options/location', { signal }))
  const bookings = useResource(`employee-bookings:${history}:${page}:${from}:${to}:${status}`, async (signal) => {
    if (!history || !status) return employeeRequest<AdminBookingsPage>('/bookings', { signal, params: { page: String(page), page_size: '10', ...(history ? { from, to } : {}) } })
    const all: AdminBooking[] = []
    let cursor = 1
    let total: number
    do {
      const result = await employeeRequest<AdminBookingsPage>('/bookings', { signal, params: { page: String(cursor), page_size: '100', from, to } })
      all.push(...result.items)
      total = result.total
      if (result.items.length === 0) break
      cursor += 1
    } while (all.length < total)
    const filtered = all.filter((item) => item.status === status)
    return { items: filtered.slice((page - 1) * 10, page * 10), page, page_size: 10, total: filtered.length }
  })

  async function addOption(kind: 'category' | 'location') {
    const name = (kind === 'category' ? newCategory : newLocation).trim()
    if (!name) return
    setBusy(true); setError('')
    try {
      const item = await employeeRequest<DestinationOption>(`/destination-options/${kind}`, { method: 'POST', body: { name } })
      if (kind === 'category') { setCategory(String(item.id)); setNewCategory(''); categories.reload() }
      else { setLocation(String(item.id)); setNewLocation(''); locations.reload() }
    } catch { setError('Pilihan tujuan belum bisa ditambahkan. Periksa nama dan coba lagi.') } finally { setBusy(false) }
  }

  function clearForm() { setEditing(null); setDriver(''); setCategory(''); setLocation(''); setDate(today); setScheduleType('per_jam'); setStart(''); setEnd(''); setNotes('') }
  async function submit(event: FormEvent) {
    event.preventDefault()
    const selected = locations.state.status === 'ready' ? locations.state.data.items.find((item) => String(item.id) === location) : null
    if (!selected) { setError('Pilih tujuan.'); return }
    setBusy(true); setError(''); setNotice('')
    try {
      await employeeRequest(editing ? `/bookings/${editing.id}` : '/bookings', { method: editing ? 'PATCH' : 'POST', body: { driver_id: Number(driver), category_id: Number(category), location_id: Number(location), destination: selected.name, schedule_type: scheduleType, start_date: date, ...(scheduleType === 'per_jam' ? { start_time: start, end_date: end ? date : null, end_time: end || null } : { end_date: date }), notes } })
      clearForm(); setNotice('Booking tersimpan.'); bookings.reload()
    } catch (caught) { setError(caught instanceof ApiError && caught.code === 'weekly_category_limit' ? 'Driver sudah menerima kategori ini dalam minggu kerja yang sama.' : caught instanceof ApiError && caught.code === 'driver_start_too_early' ? 'Jam mulai lebih awal dari jam tersedia driver.' : 'Booking belum tersimpan. Periksa isian dan coba lagi.') } finally { setBusy(false) }
  }

  function edit(booking: AdminBooking) {
    setEditing(booking); setDriver(String(booking.driver.id)); setCategory(booking.category_id ? String(booking.category_id) : ''); setLocation(booking.location_id ? String(booking.location_id) : '')
    setScheduleType(booking.schedule_type)
    setDate(booking.start_at.slice(0, 10)); setStart(booking.start_at.slice(11, 16)); setEnd(booking.end_at?.slice(11, 16) ?? ''); setNotes(booking.notes ?? '')
  }
  async function cancel(id: number) {
    setBusy(true); setError('')
    try { await employeeRequest(`/bookings/${id}/cancel`, { method: 'POST' }); setCancelId(null); bookings.reload(); setNotice('Booking dibatalkan.') }
    catch { setError('Booking belum dibatalkan. Coba lagi.') } finally { setBusy(false) }
  }

  return <main id="main" className="page" tabIndex={-1}>
    <h1 className="page__title">{history ? 'Riwayat Booking' : schedule ? 'Jadwal Hari Ini' : 'Booking'}</h1>
    {error && <Banner tone="danger" title="Belum berhasil">{error}</Banner>}
    {notice && <Banner tone="info" title="Berhasil">{notice}</Banner>}
    {drivers.state.status === 'error' && <Banner tone="danger" title="Driver belum bisa dimuat"><Button onClick={drivers.reload}>Coba lagi</Button></Banner>}
    {categories.state.status === 'error' && <Banner tone="danger" title="Kategori belum bisa dimuat"><Button onClick={categories.reload}>Coba lagi</Button></Banner>}
    {locations.state.status === 'error' && <Banner tone="danger" title="Tujuan belum bisa dimuat"><Button onClick={locations.reload}>Coba lagi</Button></Banner>}
    {division.state.status === 'error' && <Banner tone="danger" title="Divisi belum bisa dimuat"><Button onClick={division.reload}>Coba lagi</Button></Banner>}
    {(!history && !schedule || editing) && <form className="panel booking-form__fields" onSubmit={submit}>
      <h2 className="panel__title">{editing ? 'Ubah booking' : 'Buat booking'}</h2>
      <p>Pemesan: {employeeName}</p>
      <p>Divisi: {division.state.status === 'ready' ? division.state.data.items[0]?.name ?? '-' : 'Memuat...'}</p>
      <label className="field">Driver<select aria-label="Driver" className="field__input" required value={driver} onChange={(e) => setDriver(e.target.value)}><option value="">Pilih driver</option>{drivers.state.status === 'ready' && drivers.state.data.items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="field">Kategori tujuan<select aria-label="Kategori tujuan" className="field__input" required value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Pilih kategori</option>{categories.state.status === 'ready' && categories.state.data.items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="field">Kategori baru<input className="field__input" maxLength={100} value={newCategory} onChange={(e) => setNewCategory(e.target.value)} /></label><Button disabled={busy || !newCategory.trim()} onClick={() => void addOption('category')}>Tambah kategori</Button>
      <label className="field">Tujuan<select aria-label="Tujuan" className="field__input" required value={location} onChange={(e) => setLocation(e.target.value)}><option value="">Pilih tujuan</option>{locations.state.status === 'ready' && locations.state.data.items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label className="field">Tujuan baru<input className="field__input" maxLength={200} value={newLocation} onChange={(e) => setNewLocation(e.target.value)} /></label><Button disabled={busy || !newLocation.trim()} onClick={() => void addOption('location')}>Tambah tujuan</Button>
      <label className="field">Tanggal<input className="field__input" type="date" required value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="field">Tipe jadwal<select aria-label="Tipe jadwal" className="field__input" value={scheduleType} onChange={(e) => setScheduleType(e.target.value as 'per_jam' | 'full_day')}><option value="per_jam">Per jam</option><option value="full_day">Full day</option></select></label>
      {scheduleType === 'per_jam' && <><label className="field">Jam mulai<input className="field__input" type="time" required value={start} onChange={(e) => setStart(e.target.value)} /></label>
      <label className="field">Jam selesai (opsional)<input className="field__input" type="time" value={end} onChange={(e) => setEnd(e.target.value)} /></label></>}
      {scheduleType === 'per_jam' && <p className="field__hint">Kosongkan jam selesai untuk Sampai Selesai.</p>}
      <label className="field">Catatan<textarea className="field__input" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></label>
      <Button type="submit" variant="primary" disabled={busy}>Simpan booking</Button>{editing && <Button onClick={clearForm}>Batal ubah</Button>}
    </form>}
    {history && <><div className="field-row"><label className="field">Dari<input className="field__input" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1) }} /></label><label className="field">Sampai<input className="field__input" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1) }} /></label></div><label className="field">Status<select aria-label="Status" className="field__input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1) }}><option value="">Semua</option><option value="menunggu_konfirmasi">Menunggu Konfirmasi</option><option value="terjadwal">Terjadwal</option><option value="berjalan">Sedang Jalan</option><option value="selesai">Selesai</option><option value="dibatalkan">Dibatalkan</option></select></label></>}
    <section className="panel"><h2 className="panel__title">{history ? 'Riwayat' : 'Jadwal Hari Ini'}</h2>
      {bookings.state.status === 'loading' && <p>Memuat booking...</p>}
      {bookings.state.status === 'error' && <Button onClick={bookings.reload}>Muat ulang booking</Button>}
      {bookings.state.status === 'ready' && <>
        {bookings.state.data.items.length === 0 && <p>Belum ada booking.</p>}
        {bookings.state.data.items.map((item) => {
          const phone = item.driver.phone ?? (drivers.state.status === 'ready' ? drivers.state.data.items.find((d) => d.id === item.driver.id)?.phone : null)
          const digits = phone?.replace(/\D/g, '').replace(/^0/, '62')
          const own = item.requester_employee_id === employeeId && item.status !== 'selesai' && item.status !== 'dibatalkan'
          return <div className="panel" key={item.id}><p>{item.requester_name} · {item.driver.name}</p><p>{bookingTimeLabel(item, true)} · {item.destination} · {item.status_label}</p>
            {history && digits && <a className="text-link" href={`https://wa.me/${digits}`} target="_blank" rel="noreferrer">Chat WhatsApp {item.driver.name}</a>}
            {own && <><Button onClick={() => edit(item)}>Ubah</Button><Button disabled={busy} onClick={() => setCancelId(item.id)}>Batalkan</Button></>}
            {cancelId === item.id && <div role="alert"><p>Batalkan booking ini?</p><Button disabled={busy} onClick={() => void cancel(item.id)}>Ya, batalkan</Button><Button disabled={busy} onClick={() => setCancelId(null)}>Kembali</Button></div>}
          </div>
        })}
        <Pagination page={bookings.state.data.page} pageSize={bookings.state.data.page_size} total={bookings.state.data.total} itemsOnPage={bookings.state.data.items.length} noun="booking" label="Halaman booking" onPage={setPage} />
      </>}
    </section>
  </main>
}
