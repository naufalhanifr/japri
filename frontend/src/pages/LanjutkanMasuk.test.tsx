import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, expect, it, vi } from 'vitest'
import { LanjutkanMasuk } from './LanjutkanMasuk'

const TOKEN = 'abcdefghijklmnopqrstuvwxyz012345'
afterEach(() => vi.unstubAllGlobals())

const renderAt = (token = TOKEN) =>
  render(
    <MemoryRouter initialEntries={[`/lanjutkan-masuk/${token}`]}>
      <Routes><Route path="/lanjutkan-masuk/:token" element={<LanjutkanMasuk />} /></Routes>
    </MemoryRouter>,
  )

// fetch mengikuti 303: `redirected` dan `url` menunjukkan tujuan akhir.
const redirectedTo = (path: string) => ({ redirected: true, url: `http://localhost${path}` }) as Response

it('exchanges the token only when the button is pressed, then opens the booking form', async () => {
  const fetcher = vi.fn(async () => redirectedTo('/admin/booking'))
  vi.stubGlobal('fetch', fetcher)
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  renderAt()
  expect(fetcher).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Lanjutkan masuk' }))
  await waitFor(() => expect(assign).toHaveBeenCalledWith('/admin/booking'))
  expect(fetcher).toHaveBeenCalledWith(`/api/admin/telegram-login/${TOKEN}`, expect.objectContaining({ method: 'POST' }))
})

it('explains an expired or used link and hints to send /booking again', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => redirectedTo('/login')))
  renderAt()
  await userEvent.click(screen.getByRole('button', { name: 'Lanjutkan masuk' }))
  expect(await screen.findByText('Tautan Tidak Berlaku')).toBeInTheDocument()
  expect(screen.getByText(/Kirim \/booking ke bot lagi/)).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Lanjutkan masuk' })).not.toBeInTheDocument()
})

it('shows an error and allows retry when the request fails', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network') }))
  renderAt()
  await userEvent.click(screen.getByRole('button', { name: 'Lanjutkan masuk' }))
  expect(await screen.findByText('Belum Bisa Masuk')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Lanjutkan masuk' })).toBeEnabled()
})

it('rejects a malformed token without calling the server', () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  renderAt('x')
  expect(screen.getByText('Tautan Tidak Berlaku')).toBeInTheDocument()
  expect(fetcher).not.toHaveBeenCalled()
})
