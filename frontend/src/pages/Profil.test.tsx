import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setCsrfToken } from '../api/session'
import { App } from '../App'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const error = (status: number, code: string) => json({ error: { code, message: code, details: null } }, status)

const admin = { id: 1, email: 'admin@contoh.id', display_name: 'Nadia Putri' }
const employee = { id: 5, npp: '100245', display_name: 'Sari Wulandari', division_id: 2, must_change_password: false }

function stub(role: 'admin' | 'employee', handlers: Record<string, () => Response> = {}) {
  const calls: { method: string; path: string; body: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname
    const method = init?.method ?? 'GET'
    calls.push({ method, path, body: typeof init?.body === 'string' ? JSON.parse(init.body) : null })
    if (handlers[`${method} ${path}`]) return handlers[`${method} ${path}`]()
    if (path === '/api/admin/me') return role === 'admin' ? json({ admin, csrf_token: 'c' }) : error(401, 'unauthenticated')
    if (path === '/api/employee/me') return role === 'employee' ? json({ employee, csrf_token: 'c' }) : error(401, 'unauthenticated')
    if (path === '/api/admin/profile') return json({ admin: { ...admin, telegram_link: null, is_grab_contact: false } })
    if (path === '/api/employee/divisions') return json({ items: [{ id: 2, name: 'Keuangan' }] })
    return json({ items: [] })
  }))
  return calls
}

const renderProfil = () => render(<MemoryRouter initialEntries={['/profil']}><App /></MemoryRouter>)

afterEach(() => {
  vi.unstubAllGlobals()
  setCsrfToken(null)
})

describe('Profil', () => {
  it('lets an admin change the name and sends only what changed', async () => {
    const calls = stub('admin', { 'PATCH /api/admin/profile': () => json({ admin: { ...admin, display_name: 'Nadia P.' } }) })
    renderProfil()
    const user = userEvent.setup()
    const name = await screen.findByLabelText('Nama')
    await user.clear(name)
    await user.type(name, 'Nadia P.')
    await user.click(screen.getByRole('button', { name: 'Simpan Perubahan' }))
    expect(await screen.findByText('Profil disimpan')).toBeInTheDocument()
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ display_name: 'Nadia P.' })
    expect(screen.getByRole('button', { name: /^Menu profil Nadia P\./ })).toBeInTheDocument()
  })

  it('shows the division read-only for an employee and reports a taken NPP', async () => {
    stub('employee', { 'PATCH /api/employee/profile': () => error(409, 'npp_exists') })
    renderProfil()
    const user = userEvent.setup()
    expect(await screen.findByLabelText('Divisi')).toHaveAttribute('readonly')
    await waitFor(() => expect(screen.getByLabelText('Divisi')).toHaveValue('Keuangan'))
    const npp = screen.getByLabelText('NPP')
    await user.clear(npp)
    await user.type(npp, '100999')
    await user.click(screen.getByRole('button', { name: 'Simpan Perubahan' }))
    expect(await screen.findByText('NPP sudah dipakai akun lain.')).toBeInTheDocument()
    expect(screen.getByLabelText('NPP')).toHaveFocus()
  })

  it('checks the new password locally and keeps a wrong current password out of the expired-session flow', async () => {
    stub('employee', { 'POST /api/employee/change-password': () => error(401, 'invalid_credentials') })
    renderProfil()
    const user = userEvent.setup()
    const section = within(await screen.findByRole('region', { name: 'Ganti Password' }))
    await user.type(section.getByLabelText('Password Saat Ini', { selector: 'input' }), 'salah')
    await user.type(section.getByLabelText('Password Baru', { selector: 'input' }), 'password-baru-12')
    await user.type(section.getByLabelText('Konfirmasi Password Baru', { selector: 'input' }), 'beda-sekali-ya')
    await user.click(section.getByRole('button', { name: 'Ganti Password' }))
    expect(await section.findByText('Konfirmasi tidak sama dengan password baru.')).toBeInTheDocument()
    expect(section.getByLabelText('Konfirmasi Password Baru', { selector: 'input' })).toHaveFocus()

    await user.clear(section.getByLabelText('Konfirmasi Password Baru', { selector: 'input' }))
    await user.type(section.getByLabelText('Konfirmasi Password Baru', { selector: 'input' }), 'password-baru-12')
    await user.click(section.getByRole('button', { name: 'Ganti Password' }))
    expect(await section.findByText('Password saat ini salah.')).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Sesi Berakhir' })).not.toBeInTheDocument()
  })

  it('saves the Telegram link as Grab Bisnis contact and shows a 422 under the link', async () => {
    let reject = true
    const calls = stub('admin', {
      'PATCH /api/admin/profile': () => (reject
        ? json({ error: { code: 'grab_contact_needs_link', message: 'Isi Link Telegram dulu.', details: null } }, 422)
        : json({ admin: { ...admin, telegram_link: 'nadia_p', is_grab_contact: true } })),
    })
    renderProfil()
    const user = userEvent.setup()
    await user.click(await screen.findByRole('checkbox', { name: 'Jadikan kontak Grab Bisnis' }))
    await user.click(screen.getByRole('button', { name: 'Simpan Kontak' }))
    expect(await screen.findByText('Isi Link Telegram dulu.')).toBeInTheDocument()
    reject = false
    await user.type(screen.getByLabelText('Link Telegram'), '@nadia_p')
    await user.click(screen.getByRole('button', { name: 'Simpan Kontak' }))
    expect(await screen.findByText('Kontak disimpan')).toBeInTheDocument()
    expect(calls.filter((c) => c.method === 'PATCH').at(-1)!.body).toEqual({ telegram_link: '@nadia_p', is_grab_contact: true })
    expect(screen.getByLabelText('Link Telegram')).toHaveValue('nadia_p')
  })

  it('sends the visitor to login', async () => {
    stub('admin', { 'GET /api/admin/me': () => error(401, 'unauthenticated') })
    renderProfil()
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
  })
})
