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
    expect(screen.getByText(/Nomor tidak ditampilkan di browser/)).toBeInTheDocument()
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
})
