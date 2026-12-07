import { END_TIMES, START_TIMES, shortDay, timeChoices, type DaySlot } from '../lib/bookingForm'
import { Field, FieldError } from './Fields'
import { TimeField } from './TimeField'

// Jam per hari untuk pesanan per jam lintas hari (PRD 17 S4): satu baris per tanggal. Jam selesai boleh kosong (PRD 18 T3).
export function DaySlotFields({ idBase, slots, error, onChange }: {
  idBase: string
  slots: DaySlot[]
  error?: string
  onChange: (date: string, field: 'start_time' | 'end_time', value: string) => void
}) {
  return (
    <fieldset className="day-slots">
      <legend className="field__label">Jam per hari</legend>
      {slots.map((slot) => {
        const day = shortDay(slot.date)
        const start = `${idBase}-${slot.date}-start`
        const end = `${idBase}-${slot.date}-end`
        return (
          <div className="field-row" key={slot.date}>
            <Field label={`Mulai ${day}`} htmlFor={start}>
              <TimeField id={start} value={slot.start_time} choices={timeChoices(START_TIMES, slot.start_time)} placeholder="Ketik atau pilih jam"
                invalid={Boolean(error)} onChange={(v) => onChange(slot.date, 'start_time', v)} />
            </Field>
            <Field label={`Selesai ${day}`} htmlFor={end}>
              <TimeField id={end} value={slot.end_time} choices={timeChoices(END_TIMES, slot.end_time)} placeholder="Sampai Selesai" open midnight
                invalid={Boolean(error)} onChange={(v) => onChange(slot.date, 'end_time', v)} />
            </Field>
          </div>
        )
      })}
      {error && <FieldError id={`${idBase}-day-slots-error`}>{error}</FieldError>}
    </fieldset>
  )
}
