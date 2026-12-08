import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { Truncate } from './Truncate'

afterEach(() => vi.restoreAllMocks())

it('shows the full text on tap only when it is cut off', async () => {
  const width = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(0)
  const short = render(<Truncate text="Bogor" />)
  await userEvent.click(screen.getByText('Bogor'))
  expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  short.unmount()

  width.mockReturnValue(500)
  render(<Truncate text="Kantor Wilayah Bogor" />)
  await userEvent.click(screen.getByText('Kantor Wilayah Bogor'))
  expect(screen.getByRole('tooltip')).toHaveTextContent('Kantor Wilayah Bogor')
})
