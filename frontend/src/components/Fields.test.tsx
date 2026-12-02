import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { DateField, SelectField, TimeField } from './Fields'

function Labeled({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <>
      <span id="f-label">{label}</span>
      {children}
    </>
  )
}

function Select() {
  const [value, setValue] = useState('')
  return (
    <Labeled label="Divisi">
      <SelectField
        id="f"
        labelId="f-label"
        value={value}
        placeholder="Pilih divisi"
        options={[{ value: '1', label: 'Keuangan' }, { value: '2', label: 'Hukum' }, { value: '3', label: 'SDM' }]}
        onChange={setValue}
      />
    </Labeled>
  )
}

describe('SelectField', () => {
  it('works with the keyboard like a select', async () => {
    render(<Select />)
    const box = screen.getByRole('combobox', { name: 'Divisi' })
    expect(box).toHaveTextContent('Pilih divisi')
    box.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(box).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{ArrowDown}{Enter}')
    expect(box).toHaveTextContent('Hukum')
    expect(box).toHaveAttribute('aria-expanded', 'false')
    await userEvent.keyboard('{ArrowDown}{End}{Escape}')
    expect(box).toHaveTextContent('Hukum')
    await userEvent.keyboard('{ArrowDown}{End}{Enter}')
    expect(box).toHaveTextContent('SDM')
  })
})

describe('SelectField with disabled options', () => {
  it('skips disabled options with the keyboard and ignores clicks on them', async () => {
    function Gated() {
      const [value, setValue] = useState('')
      return (
        <Labeled label="Driver">
          <SelectField
            id="g"
            labelId="f-label"
            value={value}
            placeholder="Pilih driver"
            options={[{ value: '1', label: 'Budi' }, { value: '2', label: 'Agus', disabled: true }, { value: '3', label: 'Hari' }]}
            onChange={setValue}
          />
        </Labeled>
      )
    }
    render(<Gated />)
    const box = screen.getByRole('combobox', { name: 'Driver' })
    box.focus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    expect(box).toHaveTextContent('Hari')
    await userEvent.click(box)
    await userEvent.click(screen.getByRole('option', { name: 'Agus' }))
    expect(box).toHaveTextContent('Hari')
  })
})

function Time() {
  const [value, setValue] = useState('')
  return (
    <Labeled label="Jam mulai">
      <TimeField id="f" labelId="f-label" value={value} onChange={setValue} />
      <button>lain</button>
    </Labeled>
  )
}

describe('TimeField', () => {
  it('tidies typed times to 24-hour HH:MM when leaving the field', async () => {
    render(<Time />)
    const input = screen.getByRole('textbox', { name: 'Jam mulai' })
    await userEvent.type(input, '1330')
    await userEvent.tab()
    expect(input).toHaveValue('13:30')
  })
})

function DateOnly() {
  const [value, setValue] = useState('2026-11-24')
  return (
    <Labeled label="Tanggal">
      <DateField id="f" labelId="f-label" value={value} today="2026-11-23" minDate="2026-11-23" onChange={setValue} />
    </Labeled>
  )
}

describe('DateField', () => {
  it('shows the date like the screen and ignores days before today', async () => {
    render(<DateOnly />)
    const trigger = screen.getByRole('button', { name: 'Tanggal' })
    expect(trigger).toHaveTextContent('Sel, 24 Nov 2026')
    await userEvent.click(trigger)
    expect(screen.getByText('Tanggal sebelum hari ini tidak bisa dipilih.')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Jumat, 20 November 2026' }))
    expect(trigger).toHaveTextContent('Sel, 24 Nov 2026')
    await userEvent.click(screen.getByRole('button', { name: 'Rabu, 25 November 2026' }))
    expect(trigger).toHaveTextContent('Rab, 25 Nov 2026')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })
})

describe('DateField inside a dialog', () => {
  it('closes only the calendar on Escape', async () => {
    render(
      <dialog open>
        <DateOnly />
      </dialog>,
    )
    await userEvent.click(screen.getByRole('button', { name: 'Tanggal' }))
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
    document.dispatchEvent(escape)
    expect(escape.defaultPrevented).toBe(true)
  })
})
