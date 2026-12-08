import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { adminDriver } from '../test-fixtures'
import { DriverFormDialog } from './DriverFormDialog'

afterEach(() => vi.unstubAllGlobals())

it('needs NPP and password together for a new login, never shows them, and sends both', async () => {
  const bodies: unknown[] = []
  vi.stubGlobal('fetch', vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)))
    return new Response(JSON.stringify(adminDriver(1)), { status: 200 })
  }))
  render(<DriverFormDialog driver={adminDriver(1, { has_login: false })} drivers={[]} onSaved={() => {}} onCancel={() => {}} />)
  const npp = screen.getByRole('textbox', { name: 'NPP' })
  expect(npp).toHaveValue('')
  await userEvent.type(npp, 'DRV-01')
  await userEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }))
  expect(screen.getByText('Isi password sementara untuk membuat akun login.')).toBeInTheDocument()
  expect(bodies).toHaveLength(0)

  await userEvent.type(screen.getByLabelText('Password Sementara'), 'x'.repeat(16))
  await userEvent.click(screen.getByRole('button', { name: 'Simpan Perubahan' }))
  await waitFor(() => expect(bodies).toEqual([{ npp: 'DRV-01', temporary_password: 'x'.repeat(16) }]))
  expect(document.body).not.toHaveTextContent(/Nomor tidak ditampilkan/)
})
