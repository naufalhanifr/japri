import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ToastProvider, useToast, type ToastKind } from './Toast'

function Trigger({ kind }: { kind?: ToastKind }) {
  const toast = useToast()
  return <button onClick={() => toast('Booking disimpan', kind)}>Tampilkan</button>
}

describe('Toast', () => {
  it.each([
    [undefined, 'toast--success'],
    ['error' as const, 'toast--error'],
    ['info' as const, 'toast--info'],
  ])('shows kind %s with its style and closes on demand', async (kind, className) => {
    render(
      <ToastProvider>
        <Trigger kind={kind} />
      </ToastProvider>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Tampilkan' }))
    const toast = screen.getByText('Booking disimpan').closest('.toast')
    expect(toast).toHaveClass(className)
    await userEvent.click(screen.getByRole('button', { name: 'Tutup pemberitahuan' }))
    expect(screen.queryByText('Booking disimpan')).not.toBeInTheDocument()
  })

  it('replaces the previous toast instead of stacking', async () => {
    function Two() {
      const toast = useToast()
      return <><button onClick={() => toast('Pertama')}>A</button><button onClick={() => toast('Kedua')}>B</button></>
    }
    render(<ToastProvider><Two /></ToastProvider>)
    await userEvent.click(screen.getByRole('button', { name: 'A' }))
    await userEvent.click(screen.getByRole('button', { name: 'B' }))
    expect(screen.queryByText('Pertama')).not.toBeInTheDocument()
    expect(screen.getByText('Kedua')).toBeInTheDocument()
  })
})
