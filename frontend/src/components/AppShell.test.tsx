import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import { AppShell } from './AppShell'

vi.mock('../auth/AuthContext', () => ({
  useAuth: () => ({ state: { status: 'admin', admin: { display_name: 'Admin', email: 'a@contoh.id' } }, logout: vi.fn() }),
}))
vi.mock('./Toast', () => ({ useToast: () => vi.fn() }))

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppShell><p>isi</p></AppShell>
    </MemoryRouter>,
  )

describe('Sidebar admin: menu Kelola', () => {
  it('tertutup di halaman lain dan terbuka lewat tombol', async () => {
    renderAt('/admin/booking')
    const kelola = screen.getByRole('button', { name: 'Kelola' })
    expect(kelola).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('link', { name: 'Driver' })).not.toBeInTheDocument()
    await userEvent.click(kelola)
    expect(screen.getAllByRole('link', { name: /^(Driver|Pegawai|Kategori Tujuan)$/ })).toHaveLength(3)
  })

  it('terbuka sendiri bila salah satu submenu aktif', () => {
    renderAt('/admin/pegawai')
    expect(screen.getByRole('button', { name: 'Kelola' })).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'Pegawai' })).toHaveAttribute('aria-current', 'page')
  })
})
