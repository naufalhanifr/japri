import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { DriverCardData } from '../api/types'
import { booking, card } from '../test-fixtures'
import { DriverDetailDialog } from './DriverDetailDialog'

const renderDialog = (overrides: Partial<DriverCardData> = {}, onClose = vi.fn()) =>
  render(<DriverDetailDialog card={card(1, overrides)} onClose={onClose} />)

describe('DriverDetailDialog', () => {
  it('lists today trips newest first, grouped by day, with the requester as the trip title', () => {
    renderDialog({
      state: 'sedang_jalan',
      trips: [
        booking({ id: 3, requester_name: 'Maya', start_at: '2026-11-24T15:00:00+07:00', end_at: '2026-11-24T17:00:00+07:00', destination: 'Bogor' }),
        booking({ id: 1, requester_name: 'Sari', status: 'berjalan', overdue: true, destination: 'Bandara', notes: 'Bawa berkas' }),
        booking({ id: 2, requester_name: 'Rudi', status: 'berjalan', start_at: '2026-11-23T22:00:00+07:00', end_at: null, destination: 'Cikarang' }),
      ],
      trip_total: 3,
    })
    const dialog = screen.getByRole('dialog', { name: 'Detail Driver' })
    expect(within(dialog).getByRole('heading', { name: 'Detail Driver', level: 2 })).toBeInTheDocument()
    // Judul dan tombol tutup satu baris.
    expect(within(dialog).getByRole('button', { name: 'Tutup detail' }).parentElement).toContainElement(within(dialog).getByRole('heading', { level: 2 }))

    const groups = within(dialog).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(groups).toEqual(['Selasa, 24 November 2026', 'Senin, 23 November 2026'])
    expect(within(dialog).getByText('2 perjalanan')).toBeInTheDocument()
    expect(within(dialog).getByText('1 perjalanan')).toBeInTheDocument()

    const items = within(dialog).getAllByRole('listitem')
    expect(items.map((li) => within(li).getByText(/^(Maya|Sari|Rudi)$/).textContent)).toEqual(['Maya', 'Sari', 'Rudi'])
    expect(within(items[1]).getByText('Melewati Jam Selesai')).toBeInTheDocument()
    expect(within(items[1]).getByText('Sedang Jalan')).toBeInTheDocument()
    expect(within(items[1]).getByText('Sudah lewat jam selesai 11:00. Belum ditandai selesai.')).toBeInTheDocument()
    expect(items[1]).toHaveTextContent('Catatan: Bawa berkas')
    expect(items[0]).toHaveTextContent('Catatan: -')
    expect(items[2]).toHaveTextContent('Jam: 22:00 - selesai')
    // Pemesan hanya sebagai judul, tidak diulang sebagai baris.
    expect(within(dialog).queryByText(/^Pemesan:/)).not.toBeInTheDocument()
    expect(dialog).not.toHaveTextContent(/telepon|whatsapp|\+62|08\d{6,}/i)
  })

  it('says there are no trips today, with the booking hint for Standby and the leave wording for Cuti', () => {
    const { unmount } = renderDialog({ state: 'standby', trips: [], trip_total: 0 })
    expect(screen.getByText('Tidak Ada Perjalanan Hari Ini')).toBeInTheDocument()
    expect(screen.getByText('Driver bisa dipesan. Hubungi Alvin lewat telegram atau Login untuk memesan.')).toBeInTheDocument()
    unmount()
    renderDialog({ state: 'cuti', trips: [], trip_total: 0 })
    expect(screen.getByText(/sedang cuti dan tidak bisa dipesan/)).toBeInTheDocument()
  })

  it('does not move focus onto the title', () => {
    renderDialog({ trips: [] })
    expect(document.activeElement?.tagName).not.toBe('H2')
  })

  it('closes from Tutup and from the X button', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const { unmount } = renderDialog({ trips: [] }, onClose)
    await user.click(screen.getByRole('button', { name: 'Tutup' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    unmount()
    renderDialog({ trips: [] }, onClose)
    await user.click(screen.getByRole('button', { name: 'Tutup detail' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })
})
