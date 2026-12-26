import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/Toast'
import { AdminCategories } from './AdminCategories'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function stub(overrides: Record<string, () => Response> = {}) {
  const calls: { method: string; path: string; body: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init?.method ?? 'GET'
    calls.push({ method, path: url.pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    const route = overrides[`${method} ${url.pathname}`]
    if (route) return route()
    if (url.pathname === '/api/admin/divisions') return json({ items: [{ id: 1, name: 'Keuangan' }, { id: 2, name: 'SDM' }] })
    if (url.pathname === '/api/admin/destination-options/category' && method === 'GET') {
      return json({ items: url.searchParams.get('division_id') === '1' ? [{ id: 7, name: 'Operasional', is_active: true }] : [{ id: 8, name: 'Antar Dokumen', is_active: true }] })
    }
    return json({}, 404)
  }))
  return calls
}

const renderPage = () => render(<ToastProvider><AdminCategories /></ToastProvider>)

afterEach(() => vi.unstubAllGlobals())

describe('Kelola Kategori Tujuan', () => {
  it('lists the categories of every division and filters by division', async () => {
    stub()
    renderPage()
    const user = userEvent.setup()
    const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1)
    await screen.findByRole('table')
    expect(rows().map((r) => r.textContent)).toEqual([expect.stringContaining('Operasional'), expect.stringContaining('Antar Dokumen')])
    await user.click(screen.getByRole('combobox', { name: 'Divisi' }))
    await user.click(screen.getByRole('option', { name: 'SDM' }))
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toHaveTextContent('Antar Dokumen')
  })

  it('shows a duplicate category error on the field, not a success toast (JAPRI-213 F8)', async () => {
    stub({ 'POST /api/admin/destination-options/category': () => json({ error: { code: 'destination_option_exists', message: 'Kategori sudah ada.' } }, 409) })
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Tambah Kategori' }))
    const dialog = screen.getByRole('dialog', { name: 'Tambah Kategori Tujuan' })
    await user.click(within(dialog).getByRole('combobox', { name: 'Divisi' }))
    await user.click(screen.getByRole('option', { name: 'Keuangan' }))
    await user.type(within(dialog).getByLabelText('Nama Kategori'), 'Operasional')
    await user.click(within(dialog).getByRole('button', { name: 'Simpan Kategori' }))
    expect(await within(dialog).findByText('Nama kategori sudah dipakai di divisi ini.')).toBeInTheDocument()
    expect(screen.queryByText('Kategori ditambahkan')).not.toBeInTheDocument()
  })

  it('adds a category to a division and renames one', async () => {
    const calls = stub({
      'POST /api/admin/destination-options/category': () => json({ id: 9, name: 'Kunjungan Klien' }, 201),
      'PATCH /api/admin/destination-options/category/7': () => json({ id: 7, name: 'Operasional Baru' }),
    })
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Tambah Kategori' }))
    let dialog = screen.getByRole('dialog', { name: 'Tambah Kategori Tujuan' })
    await user.click(within(dialog).getByRole('button', { name: 'Simpan Kategori' }))
    expect(within(dialog).getByText('Pilih divisi.')).toBeInTheDocument()
    expect(within(dialog).getByText('Nama kategori wajib diisi.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('combobox', { name: 'Divisi' }))
    await user.click(screen.getByRole('option', { name: 'Keuangan' }))
    await user.type(within(dialog).getByLabelText('Nama Kategori'), 'Kunjungan Klien')
    await user.click(within(dialog).getByRole('button', { name: 'Simpan Kategori' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ division_id: 1, name: 'Kunjungan Klien' })

    await user.click(screen.getByRole('button', { name: 'Ubah Operasional' }))
    dialog = screen.getByRole('dialog', { name: 'Ubah Kategori Tujuan' })
    expect(within(dialog).getByLabelText('Divisi')).toHaveAttribute('readonly')
    await user.clear(within(dialog).getByLabelText('Nama Kategori'))
    await user.type(within(dialog).getByLabelText('Nama Kategori'), 'Operasional Baru')
    await user.click(within(dialog).getByRole('button', { name: 'Simpan Kategori' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'PATCH')?.body).toEqual({ name: 'Operasional Baru' }))
  })

  it('confirms before deleting and says old bookings keep their category', async () => {
    const calls = stub({ 'DELETE /api/admin/destination-options/category/7': () => new Response(null, { status: 204 }) })
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Hapus Operasional' }))
    const dialog = screen.getByRole('dialog', { name: 'Hapus Kategori?' })
    expect(within(dialog).getByText(/Pesanan lama tetap menampilkan kategorinya/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Hapus Kategori' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true)
  })

  it('offers a retry when loading fails', async () => {
    stub({ 'GET /api/admin/divisions': () => json({ error: { code: 'internal_error', message: 'x', details: null } }, 500) })
    renderPage()
    expect(await screen.findByText('Kategori Belum Bisa Dimuat')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Coba Lagi' })).toBeInTheDocument()
  })
})
