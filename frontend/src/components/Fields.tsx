import { useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { MAX_RANGE_DAYS } from '../config'
import { addDays, formatFieldDate, formatLongDate, formatShortDate } from '../lib/date'
import { DateRangePopover } from './DateRangePopover'
import { Icon } from './Icon'
import { markEscapeHandled } from '../lib/escapeGuard'
import { placePopup } from '../lib/popupPlacement'

// Popup `fixed` agar tidak terpotong kontainer yang bisa digulir (dialog), selalu menempel di isian aktif.
// Posisi dibaca ulang setiap frame selama terbuka: di iOS, keyboard menggeser visual viewport tanpa event gulir atau
// resize yang bisa diandalkan, jadi posisi yang hanya dihitung saat buka tertinggal. Membuka ke bawah; membalik ke atas
// bila ruang bawah kurang dan atas lebih lega. Tinggi daftar dibatasi ke ruang yang terlihat (JAPRI-210 T2).
function usePopupPlacement(open: boolean, rootRef: RefObject<HTMLElement | null>, popupRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!open) return
    let frame = 0
    let last = ''
    const place = () => {
      // Jangkar = isian atau tombolnya sendiri, bukan pembungkus yang bisa lebih tinggi.
      const anchor = rootRef.current?.querySelector<HTMLElement>('[role="combobox"]') ?? rootRef.current
      const rect = anchor?.getBoundingClientRect()
      const popup = popupRef.current
      if (rect && popup) {
        const vv = window.visualViewport
        const top = vv ? vv.offsetTop : 0
        const bottom = vv ? vv.offsetTop + vv.height : window.innerHeight
        const list = popup.querySelector('ul')
        // Tinggi isi alami (tanpa batas ruang): daftar sampai 280 px ditambah bingkai dan catatan kaki.
        const frame = list ? popup.offsetHeight - list.offsetHeight : 0
        const need = list ? Math.min(280, list.scrollHeight) + frame : popup.offsetHeight
        const { flip, room } = placePopup(rect, top, bottom, need, frame)
        const key = `${rect.left}|${rect.top}|${rect.bottom}|${rect.width}|${room}|${flip}`
        if (key !== last) {
          last = key
          Object.assign(popup.style, {
            position: 'fixed', left: `${rect.left}px`, width: `${rect.width}px`, right: 'auto', bottom: 'auto',
            top: `${flip ? rect.top - 4 : rect.bottom + 4}px`,
            transform: flip ? 'translateY(-100%)' : 'none',
          })
          popup.style.setProperty('--popup-room', `${room}px`)
        }
      }
      frame = requestAnimationFrame(place)
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [open, rootRef, popupRef])
}

// Escape saat dropdown terbuka hanya menutup dropdown, walau fokus tidak di isiannya: Safari tidak memberi fokus ke
// tombol yang diketuk, jadi keydown tidak sampai ke isian dan dialog induk ikut tertutup (JAPRI-210 T9).
function useEscapeClose(open: boolean, close: () => void) {
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })
  useEffect(() => {
    if (!open) return
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      markEscapeHandled()
      closeRef.current()
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [open])
}

// Menutup hanya saat ketuk di luar: tekan dan lepas di tempat yang sama. Gulir sentuh berakhir sebagai pointercancel
// atau bergeser jauh, jadi tidak dihitung sebagai ketuk.
const TAP_SLOP = 10
function useOutsideTap(open: boolean, rootRef: RefObject<HTMLElement | null>, close: () => void) {
  const closeRef = useRef(close)
  useEffect(() => {
    closeRef.current = close
  })
  useEffect(() => {
    if (!open) return
    let start: { x: number; y: number; outside: boolean } | null = null
    const down = (e: PointerEvent) => {
      start = { x: e.clientX, y: e.clientY, outside: !rootRef.current?.contains(e.target as Node) }
    }
    const up = (e: PointerEvent) => {
      if (start?.outside && Math.hypot(e.clientX - start.x, e.clientY - start.y) < TAP_SLOP) closeRef.current()
      start = null
    }
    const cancel = () => { start = null }
    document.addEventListener('pointerdown', down)
    document.addEventListener('pointerup', up)
    document.addEventListener('pointercancel', cancel)
    return () => {
      document.removeEventListener('pointerdown', down)
      document.removeEventListener('pointerup', up)
      document.removeEventListener('pointercancel', cancel)
    }
  }, [open, rootRef])
}

// Label + isian. `id` isian dipakai juga sebagai dasar aria-labelledby SelectField/DateField (`${id}-label`).
export function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="field">
      <label id={`${htmlFor}-label`} className="field__label" htmlFor={htmlFor}>{label}</label>
      {children}
    </div>
  )
}

export function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} className="form-error">
      <Icon name="overdue" size={14} />
      <span>{children}</span>
    </p>
  )
}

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
  // Teks tambahan yang ikut dicari (mis. NPP dan divisi) tanpa tampil.
  search?: string
  badge?: ReactNode
  // Tampil tetapi tidak bisa dipilih (misalnya driver belum terhubung Telegram).
  disabled?: boolean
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
  emptyText,
  triggerClassName = 'field__input field__trigger',
  onChange,
}: FieldA11y & {
  value: string
  options: SelectOption[]
  placeholder: string
  footer?: string
  // Teks bila tidak ada opsi.
  emptyText?: string
  triggerClassName?: string
  onChange: (value: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const listId = useId()
  const rootRef = useRef<HTMLDivElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  usePopupPlacement(open, rootRef, popupRef)
  useOutsideTap(open, rootRef, () => setOpen(false))
  useEscapeClose(open, () => setOpen(false))
  const selected = options.find((o) => o.value === value)

  // Daftar panjang (jam 15 menit): opsi aktif selalu terlihat saat membuka dan saat memakai panah.
  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active, listId])

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)))
    setOpen(true)
  }
  const choose = (index: number) => {
    const option = options[index]
    if (option?.disabled) return
    if (option) onChange(option.value)
    setOpen(false)
  }
  // Panah atas dan bawah melewati opsi yang tidak bisa dipilih.
  const step = (from: number, direction: 1 | -1) => {
    for (let i = from + direction; i >= 0 && i < options.length; i += direction) if (!options[i].disabled) return i
    return from
  }

  const onKeyDown = (event: KeyboardEvent) => {
    const last = options.length - 1
    const keys: Record<string, () => void> = {
      ArrowDown: () => (open ? setActive((i) => step(i, 1)) : show()),
      ArrowUp: () => (open ? setActive((i) => step(i, -1)) : show()),
      Home: () => open && setActive(step(-1, 1)),
      End: () => open && setActive(step(last + 1, -1)),
      Enter: () => (open ? choose(active) : show()),
      ' ': () => (open ? choose(active) : show()),
      Escape: () => { if (open) markEscapeHandled(); setOpen(false) },
      Tab: () => open && !options[active]?.disabled && choose(active),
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
        <div ref={popupRef} className="select-field__popup">
          <ul id={listId} role="listbox" aria-labelledby={labelId} className="select-field__list">
            {options.length === 0 && emptyText && <li className="select-field__empty">{emptyText}</li>}
            {options.map((option, index) => (
              <li
                key={option.value}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.value === value}
                aria-disabled={option.disabled || undefined}
                className={`select-field__option${index === active ? ' is-active' : ''}${option.disabled ? ' is-disabled' : ''}`}
                onPointerDown={(e) => e.preventDefault()}
                onPointerMove={() => !option.disabled && setActive(index)}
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

// Pilihan yang bisa dicari (combobox dengan daftar, pola WAI-ARIA): ketik untuk menyaring, panah dan Enter untuk memilih.
export function ComboField({
  id,
  labelId,
  invalid,
  describedBy,
  value,
  options,
  placeholder,
  emptyText = 'Tidak ada hasil.',
  onChange,
  onCreate,
  onFreeText,
}: FieldA11y & { value: string; options: SelectOption[]; placeholder: string; emptyText?: string; onChange: (value: string) => void; onCreate?: (name: string) => void
  // Isian bebas (jam): daftar tidak disaring, dan ketikan yang tidak dipilih dari daftar diserahkan apa adanya.
  onFreeText?: (text: string) => void }) {
  // `typed` null: kotak menampilkan pilihan saat ini; berisi teks setelah pengguna mengetik.
  const [typed, setTyped] = useState<string | null>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const comboRef = useRef<HTMLDivElement>(null)
  const popupRef = useRef<HTMLDivElement>(null)
  usePopupPlacement(open, comboRef, popupRef)
  const listId = useId()
  const selected = options.find((o) => o.value === value)
  const needle = onFreeText ? '' : (typed ?? '').trim().toLowerCase()
  const found = needle ? options.filter((o) => `${o.label} ${o.detail ?? ''} ${o.search ?? ''}`.toLowerCase().includes(needle)) : options
  // Nama yang belum ada ditawarkan sebagai opsi Tambah (nilai kosong menandai opsi baru).
  const addable = onCreate && typed && needle && !options.some((o) => o.label.trim().toLowerCase() === needle)
  const matches: SelectOption[] = addable ? [...found, { value: '', label: `Tambah “${typed.trim()}”` }] : found

  useEffect(() => {
    if (open) document.getElementById(`${listId}-${active}`)?.scrollIntoView?.({ block: 'nearest' })
  }, [open, active, listId])

  const dismiss = () => {
    setOpen(false)
    setTyped(null)
  }
  const close = () => {
    if (onFreeText && typed !== null) onFreeText(typed)
    dismiss()
  }
  // Tidak menutup lewat onBlur: di layar sentuh blur datang sebelum klik pilihan dan popup hilang sebelum tap terbaca.
  useOutsideTap(open, comboRef, close)
  useEscapeClose(open, dismiss)
  const choose = (index: number) => {
    const option = matches[index]
    if (!option || option.disabled) return
    if (addable && index === matches.length - 1) {
      onCreate(typed.trim())
      dismiss()
      return
    }
    onChange(option.value)
    dismiss()
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    const keys: Record<string, () => void> = {
      ArrowDown: () => (open ? setActive((i) => Math.min(i + 1, matches.length - 1)) : setOpen(true)),
      ArrowUp: () => open && setActive((i) => Math.max(i - 1, 0)),
      Enter: () => (onFreeText && typed !== null && active < 0 ? close() : open && choose(active)),
      Escape: () => { if (open) markEscapeHandled(); dismiss() },
      Tab: close,
    }
    const run = keys[event.key]
    if (!run) return
    if (event.key !== 'Tab' && (event.key !== 'Escape' || open)) event.preventDefault()
    run()
  }

  return (
    <div ref={comboRef} className={`select-field${onFreeText ? ' select-field--free' : ''}`}>
      <input
        id={id}
        type="text"
        role="combobox"
        className="field__input"
        autoComplete="off"
        aria-labelledby={labelId}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && matches[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        placeholder={placeholder}
        value={typed ?? (onFreeText ? value : selected?.label) ?? ''}
        onChange={(event) => {
          setTyped(event.target.value)
          setActive(onFreeText ? -1 : 0)
          setOpen(true)
        }}
        onClick={() => setOpen(true)}
        onKeyDown={onKeyDown}
        onBlur={onFreeText ? close : undefined}
      />
      {onFreeText && <Icon name="chevron" size={16} />}
      {open && (
        <div ref={popupRef} className="select-field__popup">
          <ul id={listId} role="listbox" aria-labelledby={labelId} className="select-field__list">
            {matches.length === 0 && <li className="select-field__empty">{emptyText}</li>}
            {matches.map((option, index) => (
              <li
                key={option.value || 'tambah'}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={option.value !== '' && option.value === value}
                className={`select-field__option${index === active ? ' is-active' : ''}`}
                onPointerDown={(e) => e.preventDefault()}
                onPointerMove={() => setActive(index)}
                onClick={() => choose(index)}
              >
                <span className="select-field__text">
                  <span>{option.label}</span>
                  {option.detail && <span className="field__hint">{option.detail}</span>}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

const PHONE_QUERY = '(max-width: 639px)'
const subscribePhone = (notify: () => void) => {
  const query = window.matchMedia?.(PHONE_QUERY)
  query?.addEventListener('change', notify)
  return () => query?.removeEventListener('change', notify)
}
const isPhone = () => window.matchMedia?.(PHONE_QUERY).matches ?? false

// Tanggal ke depan yang bisa dipilih di HP. shortcut: 120 hari, tambah bila booking jauh ke depan diperlukan.
const PHONE_DATE_DAYS = 120
// "Selasa, 24 Nov 2026" (ARD 37 H2).
const phoneDateLabel = (date: string) => `${formatLongDate(date).split(',')[0]}, ${formatShortDate(date)} ${date.slice(0, 4)}`

// 05 "Tanggal": tombol berisi tanggal terpilih, membuka Kalender satu tanggal.
// Di HP dengan batas awal (form booking) kalender diganti daftar tanggal dari hari ini ke depan (H2).
export function DateField({
  id,
  labelId,
  invalid,
  describedBy,
  value,
  today,
  minDate,
  maxDate,
  onChange,
}: FieldA11y & { value: string; today: string; minDate?: string; maxDate?: string; onChange: (date: string) => void }) {
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false)
  if (phone && minDate) {
    // maxDate (riwayat): daftar dari minDate sampai maxDate saja, tanpa tanggal setelahnya.
    const first = maxDate ? minDate : minDate > today ? minDate : today
    const dates: string[] = []
    for (let d = first; dates.length < (maxDate ? 3700 : PHONE_DATE_DAYS) && (!maxDate || d <= maxDate); d = addDays(d, 1)) dates.push(d)
    if (value && !dates.includes(value)) dates.unshift(value)
    return (
      <SelectField
        id={id}
        labelId={labelId}
        invalid={invalid}
        describedBy={describedBy}
        value={value}
        placeholder="Pilih Tanggal"
        options={dates.map((date) => ({ value: date, label: phoneDateLabel(date), badge: date === today ? 'Hari Ini' : undefined }))}
        footer={maxDate ? 'Daftar bisa digulir. Hanya tanggal sampai hari ini yang ditampilkan.' : 'Daftar bisa digulir. Tanggal sebelum hari ini tidak ditampilkan.'}
        onChange={onChange}
      />
    )
  }
  return (
    <div className="picker">
      <DateRangePopover
        trigger={
          <>
            <span className={value ? undefined : 'field__placeholder'}>{value ? formatFieldDate(value) : 'Pilih Tanggal'}</span>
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
