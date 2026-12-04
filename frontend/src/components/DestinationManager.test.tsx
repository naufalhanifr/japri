import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { DestinationManager } from './DestinationManager'

afterEach(() => vi.unstubAllGlobals())

it('renames a category in the selected division', async () => {
  const fetcher = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => init?.method === 'PATCH'
    ? new Response(JSON.stringify({ id: 2, name: 'Rapat baru' }))
    : new Response(JSON.stringify({ items: [{ id: 2, name: 'Rapat' }] })))
  vi.stubGlobal('fetch', fetcher)
  render(<DestinationManager divisions={[{ id: 5, name: 'Keuangan' }]} />)
  await userEvent.selectOptions(screen.getByLabelText('Divisi pilihan'), '5')
  await userEvent.click(await screen.findByRole('button', { name: 'Ubah nama' }))
  await userEvent.clear(screen.getByLabelText('Nama pilihan'))
  await userEvent.type(screen.getByLabelText('Nama pilihan'), 'Rapat baru')
  await userEvent.click(screen.getByRole('button', { name: 'Simpan' }))
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/admin/destination-options/category/2', expect.objectContaining({ method: 'PATCH', body: JSON.stringify({ name: 'Rapat baru' }) })))
})

it('creates an option in the selected division', async () => {
  const fetcher = vi.fn(async () => new Response(JSON.stringify({ items: [] })))
  vi.stubGlobal('fetch', fetcher)
  render(<DestinationManager divisions={[{ id: 5, name: 'Keuangan' }]} />)
  await userEvent.selectOptions(screen.getByLabelText('Divisi pilihan'), '5')
  await userEvent.type(screen.getByLabelText('Nama pilihan baru'), 'Kunjungan')
  await userEvent.click(screen.getByRole('button', { name: 'Tambah pilihan' }))
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/admin/destination-options/category', expect.objectContaining({ method: 'POST', body: JSON.stringify({ division_id: 5, name: 'Kunjungan' }) })))
})
