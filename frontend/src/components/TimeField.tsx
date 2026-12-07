import { useId, useState, type KeyboardEvent } from 'react'
import { normalizeTime } from '../lib/bookingForm'

// Jam yang bisa diketik atau dipilih dari daftar (PRD 18 T2). Ketikan dirapikan ke HH:MM saat keluar dari isian;
// yang tidak valid tetap ditampilkan agar validasi formulir menjelaskannya.
export function TimeField({ id, value, choices, placeholder, open = false, midnight = false, invalid, describedBy, onChange }: {
  id: string
  value: string
  choices: string[]
  placeholder: string
  // Jam selesai: kosong atau "Sampai Selesai" berarti belum diketahui; 24:00 boleh.
  open?: boolean
  midnight?: boolean
  invalid?: boolean
  describedBy?: string
  onChange: (value: string) => void
}) {
  const listId = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft === null) return
    onChange(normalizeTime(draft, { open, midnight }) ?? draft.trim())
    setDraft(null)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    commit()
  }
  return (
    <>
      <input
        id={id}
        className="field__input"
        inputMode="numeric"
        autoComplete="off"
        list={listId}
        placeholder={placeholder}
        value={draft ?? value}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={onKeyDown}
      />
      <datalist id={listId}>
        {[...(open ? ['Sampai Selesai'] : []), ...choices].map((t) => <option key={t} value={t} />)}
      </datalist>
    </>
  )
}
