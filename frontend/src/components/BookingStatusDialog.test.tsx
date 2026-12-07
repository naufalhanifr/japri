import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ApiError } from '../api/client'
import { adminBooking } from '../test-fixtures'
import { BookingStatusDialog } from './BookingStatusDialog'

describe('BookingStatusDialog konflik status', () => {
  it('pesan booking_not_active tidak menyebut Dibatalkan saat pesanan sudah Selesai', async () => {
    const api = { status: vi.fn().mockRejectedValue(new ApiError('server', 'x', { status: 409, code: 'booking_not_active' })) }
    render(<BookingStatusDialog action="complete" booking={adminBooking(1)} api={api as never} onDone={() => {}} onConflict={() => {}} onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Tandai Selesai' }))
    expect(await screen.findByText(/sudah tidak aktif, misalnya sudah Dibatalkan atau Selesai/)).toBeInTheDocument()
  })
})
