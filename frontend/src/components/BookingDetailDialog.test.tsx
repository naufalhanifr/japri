import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { booking } from '../test-fixtures'
import { BookingDetailDialog } from './BookingDetailDialog'

describe('BookingDetailDialog (PRD 17 S9)', () => {
  it('menampilkan Chat Driver hanya bila alamat chat diberikan, dan tidak menampilkan nomor', () => {
    const b = booking({ id: 1, requester_name: 'Sari', destination: 'Bandara Halim' })
    const { unmount } = render(<BookingDetailDialog booking={b} chatHref="/api/admin/drivers/1/chat" onClose={() => {}} />)
    expect(screen.getByRole('link', { name: 'Chat Driver' })).toHaveAttribute('href', '/api/admin/drivers/1/chat')
    expect(screen.queryByText(/Nomor tidak ditampilkan/)).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Detail Pesanan' })).toBeInTheDocument()
    unmount()
    render(<BookingDetailDialog booking={b} onClose={() => {}} />)
    expect(screen.queryByRole('link', { name: 'Chat Driver' })).not.toBeInTheDocument()
  })

  it('menutup lewat tombol Tutup', async () => {
    const onClose = vi.fn()
    render(<BookingDetailDialog booking={booking({ id: 2 })} onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(onClose).toHaveBeenCalled()
  })

  it('mengirim aksi yang diizinkan ke induk', async () => {
    const onAction = vi.fn()
    render(<BookingDetailDialog booking={booking({ id: 3 })} actions={['edit', 'cancel']} onAction={onAction} onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Batalkan Pesanan' }))
    expect(onAction).toHaveBeenCalledWith('cancel')
  })
})
