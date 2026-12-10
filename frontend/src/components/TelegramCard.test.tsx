import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { ToastProvider } from './Toast'
import { TelegramCard } from './TelegramCard'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
afterEach(() => vi.unstubAllGlobals())

function stub(initial: { linked: boolean }, failSettings = 0) {
  let state = { linked: initial.linked, linked_at: null, notify_employee_bookings: true, bot_username: 'japri_bot' }
  const calls: { method: string; path: string; body: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (path === '/api/admin/telegram/link-code') return json({ code: 'JP-4K7Q-92XM', deep_link: 'https://t.me/japri_bot?start=x', expires_at: '2099-01-01T10:00:00+07:00' }, 201)
    if (path === '/api/admin/telegram/settings') {
      if (failSettings-- > 0) return json({ error: { code: 'internal', message: 'x' } }, 500)
      state = { ...state, notify_employee_bookings: (calls.at(-1)!.body as { notify_employee_bookings: boolean }).notify_employee_bookings }
      return json(state)
    }
    if (path === '/api/admin/telegram/link') { state = { ...state, linked: false }; return new Response(null, { status: 204 }) }
    return json(state)
  }))
  return calls
}

const renderCard = () => render(<ToastProvider><TelegramCard /></ToastProvider>)

it('creates a link code and shows the steps for an unlinked admin', async () => {
  const calls = stub({ linked: false })
  renderCard()
  await userEvent.click(await screen.findByRole('button', { name: 'Buat Kode' }))
  expect(await screen.findByText('JP-4K7Q-92XM')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST' && c.path === '/api/admin/telegram/link-code')).toBe(true)
  expect(screen.getByRole('link', { name: 'Buka Bot' })).toHaveAttribute('rel', expect.stringContaining('noopener'))
})

it('saklar notifikasi bawaan menyala dan menyimpan pilihan admin', async () => {
  const calls = stub({ linked: true })
  renderCard()
  const toggle = await screen.findByRole('switch', { name: 'Terima Notifikasi Pesanan' })
  expect(toggle).toHaveAttribute('aria-checked', 'true')
  await userEvent.click(toggle)
  await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
  expect(toggle).toBeEnabled()
  expect(calls.filter((c) => c.path === '/api/admin/telegram/settings')).toEqual([
    { method: 'PATCH', path: '/api/admin/telegram/settings', body: { notify_employee_bookings: false } }])
})

it('saklar gagal disimpan: tampil galat dan Coba Lagi mengirim ulang', async () => {
  const calls = stub({ linked: true }, 1)
  renderCard()
  const toggle = await screen.findByRole('switch', { name: 'Terima Notifikasi Pesanan' })
  await userEvent.click(toggle)
  expect(await screen.findByText('Pengaturan notifikasi belum bisa disimpan. Coba lagi.')).toBeInTheDocument()
  expect(toggle).toHaveAttribute('aria-checked', 'true')
  await userEvent.click(screen.getByRole('button', { name: 'Coba Lagi' }))
  await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
  expect(screen.queryByText('Pengaturan notifikasi belum bisa disimpan. Coba lagi.')).not.toBeInTheDocument()
  expect(calls.filter((c) => c.method === 'PATCH')).toHaveLength(2)
})

it('asks for confirmation before unlinking', async () => {
  const calls = stub({ linked: true })
  renderCard()
  await userEvent.click(await screen.findByRole('button', { name: 'Putuskan Tautan' }))
  const dialog = await screen.findByRole('dialog')
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Putuskan Tautan' }))
  expect(await screen.findByRole('button', { name: 'Buat Kode' })).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/admin/telegram/link')).toBe(true)
})
