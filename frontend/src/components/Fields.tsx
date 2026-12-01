import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { MAX_RANGE_DAYS } from '../config'
import { formatFieldDate, parseClock } from '../lib/date'
import { DateRangePopover } from './DateRangePopover'
import { Icon } from './Icon'

interface FieldA11y {
  id: string
  labelId: string
  invalid?: boolean
  describedBy?: string
}

export interface SelectOption {
  value: string
  label: string
  detail?: string
  badge?: ReactNode
}

// 05 Design System 2.3 "Pilihan": combobox select-only (pola WAI-ARIA), agar opsi bisa memuat lencana.
export function SelectField({
  id,
  labelId,
  invalid,
  describedBy,
  value,
  options,
  placeholder,
  footer,
  triggerClassName = 'field__input field__trigger',
  onChange,
}: FieldA11y & {
  value: string
  options: SelectOption[]
  placeholder: string
  footer?: string
  triggerClassName?: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const selected = options.find((o) => o.value === value)

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    return () => document.removeEventListener('pointerdown', onPointer)
  }, [open])

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    setOpen(true)
  }
  const choose = (index: number) => {
    const option = options[index]
    if (option) onChange(option.value)
    setOpen(false)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const last = options.length - 1
    const keys: Record<string, () => void> = {
      ArrowDown: () => (open ? setActive((i) => Math.min(last, i + 1)) : show()),
      ArrowUp: () => (open ? setActive((i) => Math.max(0, i - 1)) : show()),
      Home: () => open && setActive(0),
      End: () => open && setActive(last),
      Enter: () => (open ? choose(active) : show()),
      ' ': () => (open ? choose(active) : show()),
      Escape: () => setOpen(false),
      Tab: () => open && choose(active),
    }
    const run = keys[event.key]
    if (!run) return
    if (event.key !== 'Tab' && (event.key !== 'Escape' || open)) event.preventDefault()
    run()
  }

  return (
    <div ref={rootRef} className="select-field">
      <button
        id={id}
        type="button"
        role="combobox"
        className={triggerClassName}
        aria-labelledby={labelId}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKeyDown}
      >
        <span className={selected ? undefined : 'field__placeholder'}>{selected?.label ?? placeholder}</span>
        <Icon name="chevron" size={16} />
      </button>
      {open && (
        <div className="select-field__popup">
          <ul id={listId} role="listbox" aria-labelledby={labelId} className="select-field__list">
            {options.map((option, index) => (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                className={`select-field__option${index === active ? ' is-active' : ''}`}
                onPointerDown={(e) => e.preventDefault()}
                onPointerMove={() => setActive(index)}
                onClick={() => choose(index)}
              >
                <span className="select-field__text">
                  <span>{option.label}</span>
                  {option.detail && <span className="field__hint">{option.detail}</span>}
                </span>
                {option.badge}
              </li>
            ))}
          </ul>
          {footer && <p className="field__hint select-field__footer">{footer}</p>}
        </div>
      )}
    </div>
  )
}

// 05 "Tanggal": tombol berisi tanggal terpilih, membuka Kalender satu tanggal.
export function DateField({
  id,
  labelId,
  invalid,
  describedBy,
  value,
  today,
  minDate,
  onChange,
}: FieldA11y & { value: string; today: string; minDate?: string; onChange: (date: string) => void }) {
  return (
    <div className="picker">
      <DateRangePopover
        trigger={
          <>
            <span className={value ? undefined : 'field__placeholder'}>{value ? formatFieldDate(value) : 'Pilih tanggal'}</span>
            <Icon name="calendar" size={16} />
          </>
        }
        triggerClassName="field__input field__trigger"
        triggerProps={{
          id,
          'aria-labelledby': labelId,
          'aria-invalid': invalid || undefined,
          'aria-describedby': describedBy,
        }}
        value={value ? { start: value, end: value } : null}
        today={today}
        maxDays={MAX_RANGE_DAYS}
        align="left"
        singleOnly
        minDate={minDate}
        hint={minDate ? 'Tanggal sebelum hari ini tidak bisa dipilih.' : undefined}
        onApply={({ start }) => onChange(start)}
      />
    </div>
  )
}

// 05 "Jam": format 24 jam HH:MM. Ketikan bebas dirapikan saat isian ditinggalkan.
export function TimeField({
  id,
  labelId,
  invalid,
  describedBy,
  value,
  onChange,
}: FieldA11y & { value: string; onChange: (time: string) => void }) {
  return (
    <div className="time-field">
      <input
        id={id}
        className="field__input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        placeholder="Jam"
        maxLength={5}
        value={value}
        aria-labelledby={labelId}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value)}
        onBlur={(e) => {
          const clock = parseClock(e.target.value)
          if (clock && clock !== e.target.value) onChange(clock)
        }}
      />
      <Icon name="scheduled" size={16} />
    </div>
  )
}
