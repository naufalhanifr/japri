import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ToastProvider } from '../components/Toast'
import { AdminDivisions } from './AdminDivisions'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

function stub(divisions: { id: number; name: string; is_active: boolean; employee_count: number }[], del: () => Response = () => json({ result: 'deleted' })) {
  const calls: { method: string; path: string }[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost')
    const method = init?.method ?? 'GET'
    calls.push({ method, path: url.pathname })
    if (url.pathname === '/api/admin/divisions' && method === 'GET') return json({ items: divisions })
    if (url.pathname.startsWith('/api/admin/divisions/') && method === 'DELETE') return del()
    return json({}, 404)
  }))
  return calls
}

const renderPage = () => render(<ToastProvider><AdminDivisions /></ToastProvider>)

afterEach(() => vi.unstubAllGlobals())

describe('Kelola Divisi (R4)', () => {
  it('lists divisions with their active employee count and no status column', async () => {
    stub([{ id: 1, name: 'SDMUK (dulu SDM)', is_active: true, employee_count: 8 }, { id: 2, name: 'AUDIT LAMA', is_active: false, employee_count: 0 }])
    renderPage()
    const row = (await screen.findByText('SDMUK (dulu SDM)')).closest('tr')!
    expect(within(row).getByText('8')).toBeInTheDocument()
    expect(screen.getByText('AUDIT LAMA')).toBeInTheDocument()
    expect(screen.queryByRole('columnheader', { name: 'Status' })).not.toBeInTheDocument()
  })

  it('deletes a division and confirms with a toast', async () => {
    const calls = stub([{ id: 3, name: 'PMU (baru)', is_active: true, employee_count: 0 }])
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Hapus PMU (baru)' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Hapus' }))
    expect(await screen.findByText('Divisi dihapus')).toBeInTheDocument()
    expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/admin/divisions/3')).toBe(true)
  })

  it('explains that a division with active employees cannot be deleted yet', async () => {
    stub([{ id: 1, name: 'PKP', is_active: true, employee_count: 3 }], () => json({ error: { code: 'division_has_employees', message: 'x' } }, 409))
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Hapus PKP' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Hapus' }))
    const dialog = await screen.findByRole('dialog', { name: 'Divisi PKP belum bisa dihapus' })
    expect(within(dialog).getByText('Masih ada 3 pegawai aktif di divisi ini. Pindahkan pegawai ke divisi lain dulu.')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mengerti' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })
})
