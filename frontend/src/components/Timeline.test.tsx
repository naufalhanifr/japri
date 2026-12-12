import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Timeline } from './Timeline'

const setup = () => {
  const { container } = render(<Timeline drivers={[]} items={[]} onLeaveIds={new Set()} date="2026-12-06" nowIso={null} onOpen={() => {}} />)
  const zoom = () => (container.querySelector('.tl') as HTMLElement).style.getPropertyValue('--tl-zoom')
  return { zoom, percent: screen.getByRole('status', { name: 'Zoom jadwal' }), plus: screen.getByRole('button', { name: 'Perbesar jadwal' }), minus: screen.getByRole('button', { name: 'Perkecil jadwal' }) }
}

describe('Timeline zoom (PRD 20 V8, V10)', () => {
  it('naik turun 20% dalam rentang 20% sampai 200%', async () => {
    const { zoom, percent, plus, minus } = setup()
    expect(zoom()).toBe('1')
    expect(percent).toHaveTextContent('100%')
    for (let i = 0; i < 5; i += 1) await userEvent.click(plus)
    expect(zoom()).toBe('2')
    expect(plus).toBeDisabled()
    for (let i = 0; i < 9; i += 1) await userEvent.click(minus)
    expect(zoom()).toBe('0.2')
    expect(percent).toHaveTextContent('20%')
    expect(minus).toBeDisabled()
  })

  it('cubit dua jari mengubah zoom', () => {
    const { zoom, percent } = setup()
    const region = screen.getByRole('region', { name: 'Jadwal Driver Per Jam' })
    const fingers = (gap: number) => ({ touches: [{ clientX: 0, clientY: 0 }, { clientX: gap, clientY: 0 }] })
    fireEvent.touchStart(region, fingers(100))
    fireEvent.touchMove(region, fingers(150))
    expect(zoom()).toBe('1.6')
    expect(percent).toHaveTextContent('160%')
    fireEvent.touchMove(region, fingers(137))
    expect(percent).toHaveTextContent('140%')
    fireEvent.touchMove(region, fingers(1000))
    expect(zoom()).toBe('2')
  })
})

describe('Timeline baris kosong (PRD 23 Y1)', () => {
  it('menyediakan keterangannya hanya untuk pembaca layar', () => {
    render(<Timeline drivers={[{ id: 1, name: 'Budi', vehicle_type: 'Avanza', vehicle_plate: 'B 1' }]} items={[]} onLeaveIds={new Set()} date="2026-12-06" nowIso={null} onOpen={() => {}} />)
    expect(screen.getByText('Tidak Ada Jadwal Hari Ini')).toHaveClass('visually-hidden')
  })
})

describe('Timeline geser ke jam sekarang', () => {
  it('menggeser saat pertama tampil di semua ukuran, tidak saat data diperbarui', () => {
    const offset = vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockReturnValue(900)
    const view = (nowIso: string) => <Timeline drivers={[{ id: 1, name: 'Budi', vehicle_type: 'Avanza', vehicle_plate: 'B 1' }]} items={[]} onLeaveIds={new Set()} date="2026-12-06" nowIso={nowIso} onOpen={() => {}} />
    const { rerender } = render(view('2026-12-06T08:00:00+07:00'))
    const region = screen.getByRole('region', { name: 'Jadwal Driver Per Jam' })
    expect(region.scrollLeft).toBe(900)
    region.scrollLeft = 100
    rerender(view('2026-12-06T08:30:00+07:00'))
    expect(region.scrollLeft).toBe(100)
    offset.mockRestore()
  })
})
