import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ComboField, DateField, SelectField } from './Fields'
import { Popup } from './Popup'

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
        placeholder="Pilih Divisi"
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
    expect(box).toHaveTextContent('Pilih Divisi')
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
            placeholder="Pilih Driver"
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

describe('ComboField di layar sentuh', () => {
  it('tetap bisa memilih setelah input kehilangan fokus sebelum tap terbaca', async () => {
    function Combo() {
      const [value, setValue] = useState('')
      return (
        <Labeled label="Pemesan">
          <ComboField id="f" labelId="f-label" value={value} placeholder="Cari" options={[{ value: '1', label: 'Sari' }, { value: '2', label: 'Budi' }]} onChange={setValue} />
        </Labeled>
      )
    }
    render(<Combo />)
    const input = screen.getByRole('combobox')
    await userEvent.click(input)
    fireEvent.blur(input)
    await userEvent.click(screen.getByRole('option', { name: 'Budi' }))
    expect(input).toHaveValue('Budi')
  })

  it('menutup saat menyentuh di luar', async () => {
    render(
      <>
        <Labeled label="Pemesan"><ComboField id="f" labelId="f-label" value="" placeholder="Cari" options={[{ value: '1', label: 'Sari' }]} onChange={() => {}} /></Labeled>
        <button>luar</button>
      </>,
    )
    await userEvent.click(screen.getByRole('combobox'))
    expect(screen.getByRole('listbox')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'luar' }))
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('tidak menutup saat gulir sentuh (pointercancel atau bergeser jauh) di luar', async () => {
    render(
      <>
        <Labeled label="Pemesan"><ComboField id="f" labelId="f-label" value="" placeholder="Cari" options={[{ value: '1', label: 'Sari' }]} onChange={() => {}} /></Labeled>
        <p>luar</p>
      </>,
    )
    await userEvent.click(screen.getByRole('combobox'))
    const outside = screen.getByText('luar')
    fireEvent.pointerDown(outside, { clientX: 5, clientY: 5 })
    fireEvent(document, new Event('pointercancel'))
    fireEvent.pointerUp(outside, { clientX: 5, clientY: 5 })
    fireEvent.pointerDown(outside, { clientX: 5, clientY: 5 })
    fireEvent.pointerUp(outside, { clientX: 5, clientY: 80 })
    expect(screen.getByRole('listbox')).toBeInTheDocument()
  })
})

describe('DateField di HP', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('memakai daftar tanggal dari hari ini ke depan, bukan kalender', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    render(
      <Labeled label="Tanggal">
        <DateField id="f" labelId="f-label" value="2026-12-06" today="2026-12-06" minDate="2026-12-06" onChange={() => {}} />
      </Labeled>,
    )
    await userEvent.click(screen.getByRole('combobox'))
    const options = screen.getAllByRole('option')
    expect(options[0]).toHaveTextContent('Minggu, 6 Des 2026')
    expect(options[0]).toHaveTextContent('Hari Ini')
    expect(options[1]).toHaveTextContent('Senin, 7 Des 2026')
    expect(screen.getByText('Daftar bisa digulir. Tanggal sebelum hari ini tidak ditampilkan.')).toBeInTheDocument()
  })
})

describe('DateField riwayat di HP (JAPRI-213 N4)', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('mendaftar tanggal dari tanggal mulai sampai hari ini, tanpa masa depan dan tanpa lubang', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    render(
      <Labeled label="Tanggal">
        <DateField id="f" labelId="f-label" value="2026-12-03" today="2026-12-06" minDate="2026-12-03" maxDate="2026-12-06" onChange={() => {}} />
      </Labeled>,
    )
    await userEvent.click(screen.getByRole('combobox'))
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual([
      expect.stringContaining('Kamis, 3 Des 2026'),
      expect.stringContaining('Jumat, 4 Des 2026'),
      expect.stringContaining('Sabtu, 5 Des 2026'),
      expect.stringContaining('Minggu, 6 Des 2026'),
    ])
  })
})

describe('Popup mengikuti isian', () => {
  afterEach(() => vi.restoreAllMocks())

  it('ikut bergeser bila posisi isian berubah tanpa event gulir atau resize', async () => {
    let top = 100
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const isRoot = this.getAttribute('role') === 'combobox'
      return { x: 10, y: isRoot ? top : 0, left: 10, top: isRoot ? top : 0, width: 300, height: 44, right: 310, bottom: isRoot ? top + 44 : 0, toJSON: () => ({}) } as DOMRect
    })
    render(
      <Labeled label="Divisi">
        <SelectField id="f" labelId="f-label" value="" placeholder="Pilih" options={[{ value: '1', label: 'Keuangan' }]} onChange={() => {}} />
      </Labeled>,
    )
    await userEvent.click(screen.getByRole('combobox'))
    const popup = document.querySelector('.select-field__popup') as HTMLElement
    expect(popup.style.top).toBe('148px')
    top = 300
    await waitFor(() => expect(popup.style.top).toBe('348px'))
  })
})

describe('SelectField kosong (JAPRI-210 N3)', () => {
  it('shows the empty text instead of an empty popup', async () => {
    render(<Labeled label="Kategori"><SelectField id="f" labelId="f-label" value="" placeholder="Pilih" options={[]} emptyText="Pilih pemesan dulu." onChange={() => {}} /></Labeled>)
    await userEvent.click(screen.getByRole('combobox'))
    expect(screen.getByText('Pilih pemesan dulu.')).toBeInTheDocument()
  })
})

describe('Escape inside a dialog (JAPRI-210 T9)', () => {
  it('closes only the open dropdown, not the dialog, even when Safari still fires cancel', async () => {
    const onClose = vi.fn()
    render(<Popup title="Sheet" onClose={onClose}><Select /></Popup>)
    const box = screen.getByRole('combobox', { name: 'Divisi' })
    box.focus()
    await userEvent.keyboard('{ArrowDown}')
    expect(box).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{Escape}')
    fireEvent(screen.getByRole('dialog', { hidden: true }), new Event('cancel', { cancelable: true }))
    expect(box).toHaveAttribute('aria-expanded', 'false')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('also closes the dropdown when focus is elsewhere, as in Safari where tapping a button does not focus it', async () => {
    const onClose = vi.fn()
    render(<Popup title="Sheet" onClose={onClose}><Select /></Popup>)
    const box = screen.getByRole('combobox', { name: 'Divisi' })
    await userEvent.click(box)
    ;(document.activeElement as HTMLElement | null)?.blur()
    fireEvent.keyDown(document.body, { key: 'Escape' })
    fireEvent(screen.getByRole('dialog', { hidden: true }), new Event('cancel', { cancelable: true }))
    expect(box).toHaveAttribute('aria-expanded', 'false')
    expect(onClose).not.toHaveBeenCalled()
  })
})
