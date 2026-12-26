import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { HistoryExportDialog } from './HistoryExportDialog'

afterEach(() => vi.unstubAllGlobals())

it.each([
  [404, 'export_empty', 'Belum ada pesanan di bulan ini.'],
  [422, 'date_out_of_bounds', 'Tanggal di luar batas.'],
])('shows the server message for %s (JAPRI-213 F5)', async (status, code, message) => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { code, message } }), { status })))
  render(<HistoryExportDialog today="2026-12-10" drivers={[]} onDone={() => {}} onCancel={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: 'Unduh Excel' }))
  expect(await screen.findByText(message)).toBeInTheDocument()
})

it('keeps the generic message for other failures', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('x', { status: 500 })))
  render(<HistoryExportDialog today="2026-12-10" drivers={[]} onDone={() => {}} onCancel={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: 'Unduh Excel' }))
  expect(await screen.findByText('Ekspor belum bisa diunduh. Coba lagi.')).toBeInTheDocument()
})
