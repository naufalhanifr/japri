import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { ToastProvider } from './Toast'
import { TelegramCard } from './TelegramCard'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
afterEach(() => vi.unstubAllGlobals())

function stub(initial: { linked: boolean }) {
  let state = { linked: initial.linked, linked_at: null, bot_username: 'japri_bot' }
  const calls: { method: string; path: string; body: unknown }[] = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input)
    const method = init?.method ?? 'GET'
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (path === '/api/admin/telegram/link-code') return json({ code: 'JP-4K7Q-92XM', deep_link: 'https://t.me/japri_bot?start=x', expires_at: '2099-01-01T10:00:00+07:00' }, 201)
    if (path === '/api/admin/telegram/link') { state = { ...state, linked: false }; return new Response(null, { status: 204 }) }
    return json(state)
  }))
  return calls
}

const renderCard = () => render(<ToastProvider><TelegramCard /></ToastProvider>)

it('creates a link code and shows the steps for an unlinked admin', async () => {
  const calls = stub({ linked: false })
  renderCard()
  await userEvent.click(await screen.findByRole('button', { name: 'Buat kode' }))
  expect(await screen.findByText('JP-4K7Q-92XM')).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'POST' && c.path === '/api/admin/telegram/link-code')).toBe(true)
  expect(screen.getByRole('link', { name: 'Buka bot' })).toHaveAttribute('rel', expect.stringContaining('noopener'))
})

it('tidak punya sakelar notifikasi: admin tertaut menerima semua notifikasi', async () => {
  stub({ linked: true })
  renderCard()
  await screen.findByRole('button', { name: 'Putuskan tautan' })
  expect(screen.queryByRole('switch')).not.toBeInTheDocument()
})

it('asks for confirmation before unlinking', async () => {
  const calls = stub({ linked: true })
  renderCard()
  await userEvent.click(await screen.findByRole('button', { name: 'Putuskan tautan' }))
  const dialog = await screen.findByRole('dialog')
  expect(calls.some((c) => c.method === 'DELETE')).toBe(false)
  await userEvent.click(within(dialog).getByRole('button', { name: 'Putuskan tautan' }))
  expect(await screen.findByRole('button', { name: 'Buat kode' })).toBeInTheDocument()
  expect(calls.some((c) => c.method === 'DELETE' && c.path === '/api/admin/telegram/link')).toBe(true)
})
