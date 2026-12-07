import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sessionRequest, setPasswordChangeHandler } from '../api/session'
import { ToastProvider } from '../components/Toast'
import { AdminAdmins } from './AdminAdmins'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const naufal = { id: 1, email: 'naufal@evora-studio.com', display_name: 'Naufal', is_superadmin: true, is_active: true, is_self: true }
const ops = { id: 2, email: 'ops@contoh.id', display_name: 'Admin Operasional', is_superadmin: false, is_active: true, is_self: false }

function stubApi() {
  const posts: unknown[] = []
  const patches: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (init?.method === 'POST' && url === '/api/admin/admins') {
      posts.push(JSON.parse(String(init.body)))
      return json({ admin: { ...ops, id: 3, email: 'baru@contoh.id', display_name: 'Baru' }, temporary_password: 'Sementara-8x' }, 201)
    }
    if (init?.method === 'PATCH') {
      patches.push(JSON.parse(String(init.body)))
      return json(ops)
    }
    return json({ items: [naufal, ops] })
  }))
  return { posts, patches }
}

const renderPage = () => render(<ToastProvider><AdminAdmins /></ToastProvider>)

afterEach(() => vi.unstubAllGlobals())

describe('AdminAdmins', () => {
  it('menampilkan daftar admin dan menandai akun sendiri', async () => {
    stubApi()
    renderPage()
    expect(await screen.findByRole('cell', { name: 'Naufal (Anda)' })).toBeInTheDocument()
    expect(screen.getByRole('cell', { name: 'Admin Operasional' })).toBeInTheDocument()
  })

  it('menampilkan sandi sementara admin baru sekali saja', async () => {
    const { posts } = stubApi()
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Tambah admin' }))
    const dialog = screen.getByRole('dialog', { name: 'Tambah Admin' })
    await userEvent.type(within(dialog).getByLabelText('Nama'), 'Baru')
    await userEvent.type(within(dialog).getByLabelText('Email'), 'baru@contoh.id')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Simpan' }))
    expect(await screen.findByText('Sementara-8x')).toBeInTheDocument()
    expect(posts).toEqual([{ email: 'baru@contoh.id', display_name: 'Baru', is_superadmin: false }])
  })

  it('tidak menonaktifkan akun sendiri, hanya menjelaskan alasannya', async () => {
    const { patches } = stubApi()
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Nonaktifkan Naufal' }))
    expect(screen.getByRole('dialog', { name: 'Anda tidak bisa menonaktifkan akun sendiri' })).toBeInTheDocument()
    expect(patches).toEqual([])
  })
})

describe('galat sandi sementara', () => {
  it('memanggil handler saat aksi admin ditolak password_change_required', async () => {
    const handler = vi.fn()
    setPasswordChangeHandler(handler)
    vi.stubGlobal('fetch', vi.fn(async () => json({ error: { code: 'password_change_required', message: 'x', details: null } }, 403)))
    await expect(sessionRequest('/api/admin/drivers')).rejects.toBeTruthy()
    expect(handler).toHaveBeenCalledTimes(1)
    setPasswordChangeHandler(null)
  })
})
