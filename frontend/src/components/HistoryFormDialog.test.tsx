import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from './Toast'
import { adminBooking, adminDriver } from '../test-fixtures'
import { HistoryFormDialog } from './HistoryFormDialog'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

// Menangkap body PATCH dan POST yang dikirim saat "Simpan riwayat" ditekan.
function stubApi() {
  const patches: Record<string, unknown>[] = []
  const creates: Record<string, unknown>[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === 'PATCH') {
      patches.push(JSON.parse(String(init.body)))
      return json(adminBooking(7))
    }
    if (init?.method === 'POST') {
      creates.push(JSON.parse(String(init.body)))
      return json(adminBooking(8))
    }
    if (url.startsWith('/api/admin/employees')) return json({ items: [{ id: 1, npp: '1001', display_name: 'Sari', division_id: 1, is_active: true, must_change_password: false }] })
    if (url.startsWith('/api/admin/divisions')) return json({ items: [{ id: 1, name: 'Keuangan' }] })
    if (url.startsWith('/api/admin/destination-options/category')) return json({ items: [{ id: 1, name: 'Kantor' }] })
    return json({})
  }))
  return { patches, creates }
}

const renderEdit = (overrides: Parameters<typeof adminBooking>[1]) => {
  const onSaved = vi.fn()
  render(
    <ToastProvider>
      <HistoryFormDialog booking={adminBooking(7, overrides)} drivers={[adminDriver(1, { name: 'Budi Santoso' })]} today="2026-12-07" onSaved={onSaved} onCancel={() => {}} />
    </ToastProvider>,
  )
  return onSaved
}

const renderAdd = () => {
  const onSaved = vi.fn()
  render(
    <ToastProvider>
      <HistoryFormDialog booking={null} drivers={[adminDriver(1, { name: 'Budi Santoso' })]} today="2026-12-07" onSaved={onSaved} onCancel={() => {}} />
    </ToastProvider>,
  )
  return onSaved
}

const save = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Simpan riwayat' }))
}

afterEach(() => vi.unstubAllGlobals())

describe('HistoryFormDialog ubah entri', () => {
  it('menyimpan entri per jam lintas hari tanpa mengubah jadwalnya', async () => {
    const { patches } = stubApi()
    const onSaved = renderEdit({ start_at: '2026-11-20T09:00:00+07:00', end_at: '2026-11-22T10:00:00+07:00', schedule_type: 'per_jam' })
    expect(within(screen.getByRole('dialog')).getByRole('radio', { name: 'Per jam' })).toBeChecked()
    await save()
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    // Tanpa perubahan jadwal, hanya status yang dikirim: jadwal dan segmen lama tidak ditulis ulang.
    expect(patches[0]).toEqual({ status: 'selesai', cancel_reason: null })
  })

  it('mengirim jam per hari hanya saat jam satu hari diubah', async () => {
    const { patches } = stubApi()
    const onSaved = renderEdit({ start_at: '2026-11-20T09:00:00+07:00', end_at: '2026-11-22T10:00:00+07:00', schedule_type: 'per_jam' })
    await userEvent.click(screen.getByRole('combobox', { name: 'Selesai Jumat, 20 Nov' }))
    await userEvent.click(screen.getByRole('option', { name: '11:00' }))
    await save()
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(patches[0]).toMatchObject({
      day_slots: [
        { date: '2026-11-20', start_time: '09:00', end_time: '11:00' },
        { date: '2026-11-21', start_time: '09:00', end_time: '10:00' },
        { date: '2026-11-22', start_time: '09:00', end_time: '10:00' },
      ],
    })
  })

  it('menyimpan Full day lintas hari tanpa mengirim jam', async () => {
    const { patches } = stubApi()
    const onSaved = renderEdit({ start_at: '2026-11-20T08:00:00+07:00', end_at: '2026-11-22T17:00:00+07:00', schedule_type: 'full_day' })
    expect(within(screen.getByRole('dialog')).getByRole('radio', { name: 'Full day' })).toBeChecked()
    expect(screen.queryByText('Jam mulai')).not.toBeInTheDocument()
    await save()
    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    // Full day tidak mengirim jadwal sama sekali bila tidak diubah.
    expect(patches[0]).toEqual({ status: 'selesai', cancel_reason: null })
  })
})

describe('HistoryFormDialog tambah', () => {
  it('mengubah tanggal mulai ikut menggeser tanggal selesai perjalanan sehari', async () => {
    const { creates } = stubApi()
    const onSaved = renderAdd()
    await userEvent.click(screen.getByRole('combobox', { name: 'Driver' }))
    await userEvent.click(screen.getByRole('option', { name: 'Budi Santoso' }))
    await userEvent.click(await screen.findByRole('combobox', { name: 'Pemesan' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Sari - Keuangan' }))
    await userEvent.click(await screen.findByRole('combobox', { name: 'Kategori tujuan' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Kantor' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Lokasi tujuan' }), 'Bandara')

    // Hari ini 7 Des: tanggal mulai dan selesai sama. Pindah mulai ke 1 Des harus ikut menggeser selesai.
    await userEvent.click(screen.getByRole('button', { name: 'Tanggal mulai' }))
    await userEvent.click(screen.getByRole('button', { name: 'Selasa, 1 Desember 2026' }))
    expect(screen.getByRole('button', { name: 'Tanggal selesai' })).toHaveTextContent('1 Des 2026')

    await userEvent.click(screen.getByRole('combobox', { name: 'Jam mulai' }))
    await userEvent.click(screen.getByRole('option', { name: '08:00' }))
    await userEvent.click(screen.getByRole('combobox', { name: 'Jam selesai' }))
    await userEvent.click(screen.getByRole('option', { name: '10:00' }))
    await save()

    await waitFor(() => expect(onSaved).toHaveBeenCalled())
    expect(creates[0]).toMatchObject({
      schedule_type: 'per_jam',
      status: 'selesai',
      start_date: '2026-12-01',
      start_time: '08:00',
      end_date: '2026-12-01',
      end_time: '10:00',
    })
  })
})
