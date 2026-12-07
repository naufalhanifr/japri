import { END_TIMES, START_TIMES, shortDay, timeChoices, type DaySlot } from '../lib/bookingForm'
import { Field, FieldError, SelectField } from './Fields'

// Jam per hari untuk pesanan per jam lintas hari (PRD 17 S4): satu baris per tanggal.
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
              <SelectField id={start} labelId={`${start}-label`} value={slot.start_time} placeholder="Pilih jam"
                options={timeChoices(START_TIMES, slot.start_time).map((t) => ({ value: t, label: t }))}
                onChange={(v) => onChange(slot.date, 'start_time', v)} />
            </Field>
            <Field label={`Selesai ${day}`} htmlFor={end}>
              <SelectField id={end} labelId={`${end}-label`} value={slot.end_time} placeholder="Pilih jam"
                options={timeChoices(END_TIMES, slot.end_time).map((t) => ({ value: t, label: t }))}
                onChange={(v) => onChange(slot.date, 'end_time', v)} />
            </Field>
          </div>
        )
      })}
      {error && <FieldError id={`${idBase}-day-slots-error`}>{error}</FieldError>}
    </fieldset>
  )
}
