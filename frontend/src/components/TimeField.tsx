import { normalizeTime, OPEN_END } from '../lib/bookingForm'
import { ComboField } from './Fields'

// Dropdown jam yang juga bisa diketik (PRD 19 U8). Ketikan dirapikan ke HH:MM saat keluar dari isian;
// yang tidak valid tetap ditampilkan agar validasi formulir menjelaskannya.
export function TimeField({ id, value, choices, placeholder, open = false, midnight = false, invalid, describedBy, onChange }: {
  id: string
  value: string
  choices: string[]
  placeholder: string
  // Jam selesai: tambah pilihan "Sampai Selesai"; 24:00 boleh.
  open?: boolean
  midnight?: boolean
  invalid?: boolean
  describedBy?: string
  onChange: (value: string) => void
}) {
  return (
    <ComboField
      id={id}
      labelId={`${id}-label`}
      value={value}
      placeholder={placeholder}
      invalid={invalid}
      describedBy={describedBy}
      options={[...(open ? [{ value: OPEN_END, label: OPEN_END }] : []), ...choices.map((t) => ({ value: t, label: t }))]}
      onChange={onChange}
      onFreeText={(text) => onChange(normalizeTime(text, { open, midnight }) ?? text.trim())}
    />
  )
}
