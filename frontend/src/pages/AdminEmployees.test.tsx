import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { AdminEmployees } from './AdminEmployees'

afterEach(() => vi.unstubAllGlobals())

it('reports rejected import rows without exposing credentials', async () => {
  const fetcher = vi.fn(async (input: RequestInfo | URL) => {
    const path = String(input)
    if (path.endsWith('/import')) return new Response(JSON.stringify({ error: { code: 'import_invalid', message: 'invalid', details: [{ row: 3, reason: 'duplicate' }] } }), { status: 422 })
    return new Response(JSON.stringify({ items: [] }), { status: 200 })
  })
  vi.stubGlobal('fetch', fetcher)
  render(<AdminEmployees />)
  const file = new File(['example'], 'pegawai.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  await userEvent.upload(screen.getByLabelText('File Excel'), file)
  await userEvent.click(screen.getByRole('button', { name: 'Impor' }))
  expect(await screen.findByText('Impor ditolak. Periksa baris 3.')).toBeInTheDocument()
  expect(screen.queryByText('example')).not.toBeInTheDocument()
  await waitFor(() => expect(fetcher).toHaveBeenCalledWith('/api/admin/employees/import', expect.objectContaining({ method: 'POST', body: file })))
})
