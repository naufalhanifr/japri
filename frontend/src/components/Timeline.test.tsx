import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Timeline } from './Timeline'

describe('Timeline zoom', () => {
  it('naik 50% per langkah, berhenti di 200% dan kembali ke 100%', async () => {
    render(<Timeline drivers={[]} items={[]} onLeaveIds={new Set()} date="2026-12-06" nowIso={null} onOpen={() => {}} />)
    const plus = screen.getByRole('button', { name: 'Perbesar jadwal' })
    const minus = screen.getByRole('button', { name: 'Perkecil jadwal' })
    expect(minus).toBeDisabled()
    await userEvent.click(plus)
    expect(screen.getByText('150%')).toBeInTheDocument()
    await userEvent.click(plus)
    expect(screen.getByText('200%')).toBeInTheDocument()
    expect(plus).toBeDisabled()
    await userEvent.click(minus)
    expect(screen.getByText('150%')).toBeInTheDocument()
  })
})
