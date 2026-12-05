import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/Toast'
import { AdminEmployees } from './AdminEmployees'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const apiError = (status: number, code: string, message = code, details: unknown = null) => json({ error: { code, message, details } }, status)

const divisions = { items: [{ id: 1, name: 'Keuangan' }, { id: 2, name: 'SDM' }] }
const sari = { id: 11, npp: '100245', display_name: 'Sari Wulandari', division_id: 1, is_active: true, must_change_password: true }
const satria = { id: 12, npp: '100318', display_name: 'Satria Nugraha', division_id: 2, is_active: true, must_change_password: false }

type Route = (init: RequestInit | undefined, url: URL) => Response
function stub(routes: Record<string, Route> = {}, items = [sari, satria]) {
  const calls: { method: string; path: string; body: unknown }[] = []
  const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init?.method ?? 'GET'
    calls.push({ method, path: url.pathname, body: typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body ?? null })
    const route = routes[`${method} ${url.pathname}`]
    if (route) return route(init, url)
    if (url.pathname === '/api/admin/employees') return json({ items })
    if (url.pathname === '/api/admin/divisions') return json(divisions)
    return json({}, 404)
  })
  vi.stubGlobal('fetch', fetcher)
  return { calls, fetcher }
}

const renderPage = () => render(<ToastProvider><AdminEmployees /></ToastProvider>)

afterEach(() => vi.unstubAllGlobals())

describe('Kelola Pegawai', () => {
  it('lists employees in a table with division and password state, and filters by search and division', async () => {
    stub()
    renderPage()
    const user = userEvent.setup()
    const rows = async () => within(await screen.findByRole('table')).getAllByRole('row').slice(1)
    expect(await rows()).toHaveLength(2)
    const first = within((await rows())[0])
    expect(first.getByText('100245')).toBeInTheDocument()
    expect(first.getByText('Keuangan')).toBeInTheDocument()
    expect(first.getByText('Sementara')).toBeInTheDocument()
    expect(within((await rows())[1]).getByText('Sudah diganti')).toBeInTheDocument()

    await user.type(screen.getByLabelText('Cari'), 'satria')
    expect(await rows()).toHaveLength(1)
    await user.clear(screen.getByLabelText('Cari'))
    await user.click(screen.getByRole('combobox', { name: 'Divisi' }))
    await user.click(screen.getByRole('option', { name: 'Keuangan' }))
    expect(await rows()).toHaveLength(1)
    await user.type(screen.getByLabelText('Cari'), 'zzz')
    expect(screen.getByText('Tidak ada pegawai yang cocok dengan pencarian ini.')).toBeInTheDocument()
  })

  it('shows the empty state and a retry on load failure', async () => {
    stub({}, [])
    renderPage()
    expect(await screen.findByText('Belum Ada Pegawai')).toBeInTheDocument()
    vi.unstubAllGlobals()
    stub({ 'GET /api/admin/employees': () => apiError(500, 'internal_error') })
    renderPage()
    expect(await screen.findByText('Pegawai belum bisa dimuat')).toBeInTheDocument()
  })

  it('adds an employee with an NPP and a temporary password, validating first', async () => {
    const { calls } = stub({ 'POST /api/admin/employees': () => json(sari, 201) })
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Tambah pegawai' }))
    const dialog = screen.getByRole('dialog', { name: 'Tambah Pegawai' })
    await user.click(within(dialog).getByRole('button', { name: 'Simpan pegawai' }))
    expect(within(dialog).getByText('NPP 3-20 karakter: huruf, angka, titik, atau strip.')).toBeInTheDocument()
    expect(within(dialog).getByText('Nama wajib diisi.')).toBeInTheDocument()
    expect(within(dialog).getByText('Pilih divisi.')).toBeInTheDocument()
    expect(within(dialog).getByText('Password sementara wajib diisi.')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'POST')).toBe(false)

    await user.type(within(dialog).getByLabelText('NPP'), '100245')
    await user.type(within(dialog).getByLabelText('Nama'), 'Sari Wulandari')
    await user.click(within(dialog).getByRole('combobox', { name: 'Divisi' }))
    await user.click(screen.getByRole('option', { name: 'Keuangan' }))
    await user.type(within(dialog).getByLabelText('Password sementara', { selector: 'input' }), 'sementara-12345')
    await user.click(within(dialog).getByRole('button', { name: 'Simpan pegawai' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.find((c) => c.method === 'POST')!.body).toEqual({ npp: '100245', display_name: 'Sari Wulandari', division_id: 1, temporary_password: 'sementara-12345' })
    expect(await screen.findByText('Pegawai ditambahkan')).toBeInTheDocument()
  })

  it('shows a taken NPP on the field and keeps the dialog open', async () => {
    stub({ 'PATCH /api/admin/employees/11': () => apiError(409, 'npp_exists') })
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Ubah Sari Wulandari' }))
    const dialog = screen.getByRole('dialog', { name: 'Ubah Pegawai' })
    expect(within(dialog).queryByLabelText('Password sementara')).not.toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText('NPP'))
    await user.type(within(dialog).getByLabelText('NPP'), '100318')
    await user.click(within(dialog).getByRole('button', { name: 'Simpan perubahan' }))
    expect(await within(dialog).findByText('NPP sudah dipakai akun lain.')).toBeInTheDocument()
  })

  it('resets a password without ever showing the old one', async () => {
    const { calls } = stub({ 'POST /api/admin/employees/11/reset-password': () => new Response(null, { status: 204 }) })
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Atur ulang password Sari Wulandari' }))
    const dialog = screen.getByRole('dialog', { name: 'Atur Ulang Password' })
    await user.type(within(dialog).getByLabelText('Password sementara baru', { selector: 'input' }), 'pendek')
    await user.click(within(dialog).getByRole('button', { name: 'Atur ulang password' }))
    expect(within(dialog).getByText(/minimal 12 karakter/)).toBeInTheDocument()
    await user.clear(within(dialog).getByLabelText('Password sementara baru', { selector: 'input' }))
    await user.type(within(dialog).getByLabelText('Password sementara baru', { selector: 'input' }), 'baru-sementara-1')
    await user.click(within(dialog).getByRole('button', { name: 'Atur ulang password' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(calls.find((c) => c.path.endsWith('reset-password'))!.body).toEqual({ temporary_password: 'baru-sementara-1' })
  })

  it('asks before deleting and reports a failed delete', async () => {
    const { calls } = stub({ 'DELETE /api/admin/employees/12': () => apiError(500, 'internal_error') })
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Hapus Satria Nugraha' }))
    const dialog = screen.getByRole('dialog', { name: 'Hapus Pegawai?' })
    expect(within(dialog).getByText(/Riwayat booking tetap tersimpan/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Hapus pegawai' }))
    expect(await within(dialog).findByText('Pegawai belum dihapus. Coba lagi.')).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'DELETE')).toHaveLength(1)
  })

  it('reports the rejected import row without exposing file content', async () => {
    const { fetcher } = stub({ 'POST /api/admin/employees/import': () => apiError(422, 'division_invalid', 'Divisi tidak ditemukan atau tidak aktif.', [{ row: 3, reason: 'division_invalid' }]) })
    renderPage()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Impor Excel' }))
    const file = new File(['example'], 'pegawai.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
    await user.upload(screen.getByLabelText('File Excel'), file)
    await user.click(screen.getByRole('button', { name: 'Impor pegawai' }))
    expect(await screen.findByText('Impor ditolak')).toBeInTheDocument()
    expect(screen.getByText('Divisi tidak ditemukan atau tidak aktif.')).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: '3' })).toBeInTheDocument()
    expect(screen.queryByText('example')).not.toBeInTheDocument()
    await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/admin/employees/import', expect.objectContaining({ method: 'POST', body: file })))
  })
})
