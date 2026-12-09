import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Timeline } from './Timeline'

const setup = () => {
  const { container } = render(<Timeline drivers={[]} items={[]} onLeaveIds={new Set()} date="2026-12-06" nowIso={null} onOpen={() => {}} />)
  const zoom = () => (container.querySelector('.tl') as HTMLElement).style.getPropertyValue('--tl-zoom')
  return { zoom, plus: screen.getByRole('button', { name: 'Perbesar jadwal' }), minus: screen.getByRole('button', { name: 'Perkecil jadwal' }) }
}

describe('Timeline zoom (PRD 20 V8, V10)', () => {
  it('naik turun 20% dalam rentang 20% sampai 200%', async () => {
    const { zoom, plus, minus } = setup()
    expect(zoom()).toBe('1')
    for (let i = 0; i < 5; i += 1) await userEvent.click(plus)
    expect(zoom()).toBe('2')
    expect(plus).toBeDisabled()
    for (let i = 0; i < 9; i += 1) await userEvent.click(minus)
    expect(zoom()).toBe('0.2')
    expect(minus).toBeDisabled()
  })

  it('cubit dua jari mengubah zoom', () => {
    const { zoom } = setup()
    const region = screen.getByRole('region', { name: 'Jadwal Driver Per Jam' })
    const fingers = (gap: number) => ({ touches: [{ clientX: 0, clientY: 0 }, { clientX: gap, clientY: 0 }] })
    fireEvent.touchStart(region, fingers(100))
    fireEvent.touchMove(region, fingers(150))
    expect(zoom()).toBe('1.5')
    fireEvent.touchMove(region, fingers(1000))
    expect(zoom()).toBe('2')
  })
})
