import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from './Toast'
import { adminBooking, adminDriver } from '../test-fixtures'
import { HistoryFormDialog } from './HistoryFormDialog'

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

// Menangkap body POST yang dikirim saat "Simpan Riwayat" ditekan.
function stubApi() {
  const creates: Record<string, unknown>[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === 'POST') {
      creates.push(JSON.parse(String(init.body)))
      return json(adminBooking(8))
    }
    if (url.startsWith('/api/admin/employees')) return json({ items: [{ id: 1, npp: '1001', display_name: 'Sari', division_id: 1, is_active: true, must_change_password: false }] })
    if (url.startsWith('/api/admin/divisions')) return json({ items: [{ id: 1, name: 'Keuangan' }] })
    if (url.startsWith('/api/admin/destination-options/category')) return json({ items: [{ id: 1, name: 'Kantor' }] })
    return json({})
  }))
  return { creates }
}

const renderAdd = () => {
  const onSaved = vi.fn()
  render(
    <ToastProvider>
      <HistoryFormDialog drivers={[adminDriver(1, { name: 'Budi Santoso' })]} today="2026-12-07" onSaved={onSaved} onCancel={() => {}} />
    </ToastProvider>,
  )
  return onSaved
}

const save = async () => {
  await userEvent.click(await screen.findByRole('button', { name: 'Simpan Riwayat' }))
}

afterEach(() => vi.unstubAllGlobals())

// Jam diketik lalu keluar dari isian (PRD 18 T2).
async function typeTime(label: string, value: string) {
  const input = screen.getByLabelText(label)
  await userEvent.clear(input)
  await userEvent.type(input, value)
  await userEvent.tab()
}

describe('HistoryFormDialog tambah', () => {
  it('mengubah tanggal mulai ikut menggeser tanggal selesai perjalanan sehari', async () => {
    const { creates } = stubApi()
    const onSaved = renderAdd()
    await userEvent.click(screen.getByRole('combobox', { name: 'Driver' }))
    await userEvent.click(screen.getByRole('option', { name: 'Budi Santoso' }))
    await userEvent.click(await screen.findByRole('combobox', { name: 'Pemesan' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Sari - Keuangan' }))
    await userEvent.click(await screen.findByRole('combobox', { name: 'Kategori Tujuan' }))
    await userEvent.click(await screen.findByRole('option', { name: 'Kantor' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Lokasi Tujuan' }), 'Bandara')

    // Hari ini 7 Des: tanggal mulai dan selesai sama. Pindah mulai ke 1 Des harus ikut menggeser selesai.
    await userEvent.click(screen.getByRole('button', { name: 'Tanggal Mulai' }))
    await userEvent.click(screen.getByRole('button', { name: 'Selasa, 1 Desember 2026' }))
    expect(screen.getByRole('button', { name: 'Tanggal Selesai' })).toHaveTextContent('1 Des 2026')

    await typeTime('Jam Mulai', '0800')
    await typeTime('Jam Selesai', '10.00')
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
