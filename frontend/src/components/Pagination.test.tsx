import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { Pagination, pageItems } from './Pagination'

describe('pageItems', () => {
  it('lists every page when few, and collapses the middle when many', () => {
    expect(pageItems(1, 3)).toEqual([1, 2, 3])
    expect(pageItems(1, 10)).toEqual([1, 2, null, 10])
    expect(pageItems(5, 10)).toEqual([1, null, 4, 5, 6, null, 10])
    expect(pageItems(10, 10)).toEqual([1, null, 9, 10])
  })
})

describe('Pagination', () => {
  it('shows the range, marks the current page, and changes page', async () => {
    const onPage = vi.fn()
    render(<Pagination page={2} pageSize={10} total={23} itemsOnPage={10} noun="booking" label="Halaman booking" onPage={onPage} />)
    expect(screen.getByText('Menampilkan 11-20 dari 23 booking')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Halaman 2' })).toHaveAttribute('aria-current', 'page')
    await userEvent.click(screen.getByRole('button', { name: 'Halaman 3' }))
    expect(onPage).toHaveBeenLastCalledWith(3)
    await userEvent.click(screen.getByRole('button', { name: 'Halaman sebelumnya' }))
    expect(onPage).toHaveBeenLastCalledWith(1)
  })

  it('disables the ends and hides the buttons for a single page', () => {
    const { rerender } = render(<Pagination page={1} pageSize={10} total={23} itemsOnPage={10} noun="booking" label="x" onPage={() => {}} />)
    expect(screen.getByRole('button', { name: 'Halaman sebelumnya' })).toBeDisabled()
    rerender(<Pagination page={3} pageSize={10} total={23} itemsOnPage={3} noun="booking" label="x" onPage={() => {}} />)
    expect(screen.getByRole('button', { name: 'Halaman berikutnya' })).toBeDisabled()
    rerender(<Pagination page={1} pageSize={10} total={4} itemsOnPage={4} noun="booking" label="x" onPage={() => {}} />)
    expect(screen.queryByRole('button', { name: 'Halaman berikutnya' })).not.toBeInTheDocument()
    expect(screen.getByText('Menampilkan 1-4 dari 4 booking')).toBeInTheDocument()
  })
})
