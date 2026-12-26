import { useId, useState } from 'react'
import { historyExportUrl } from '../api/admin'
import type { AdminDriver } from '../api/types'
import { Field, FieldError, SelectField } from './Fields'
import { FormDialog } from './FormDialog'

// Ekspor Excel bulanan (R3, admin saja). Unduhan lewat fetch agar galat tampil di dialog, bukan halaman JSON.
export function HistoryExportDialog({ today, drivers, onDone, onCancel }: {
  today: string
  drivers: AdminDriver[]
  onDone: () => void
  onCancel: () => void
}) {
  const base = useId()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [driverId, setDriverId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setFailure(null)
    if (!/^\d{4}-\d{2}$/.test(month)) {
      setError('Pilih bulan.')
      return
    }
    setError(null)
    setBusy(true)
    try {
      const response = await fetch(historyExportUrl(month, driverId), { credentials: 'same-origin' })
      if (!response.ok) {
        const body = await response.json().catch(() => null)
        const message = response.status === 404 || response.status === 422 ? body?.error?.message : null
        throw new Error(typeof message === 'string' ? message : '')
      }
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = `riwayat-${month}.xlsx`
      link.click()
      // Safari membatalkan unduhan bila URL dicabut sebelum unduhan dimulai.
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      onDone()
    } catch (error) {
      setFailure(error instanceof Error && error.message ? error.message : 'Ekspor belum bisa diunduh. Coba lagi.')
      setBusy(false)
    }
  }

  return (
    <FormDialog title="Ekspor Riwayat ke Excel" submitLabel="Unduh Excel" busy={busy} failure={failure} onSubmit={() => void submit()} onCancel={onCancel}>
      <Field label="Bulan" htmlFor={`${base}-month`}>
        <input id={`${base}-month`} type="month" className="field__input" value={month} max={today.slice(0, 7)} aria-invalid={Boolean(error)} onChange={(e) => setMonth(e.target.value)} />
        {error && <FieldError id={`${base}-month-error`}>{error}</FieldError>}
      </Field>
      <Field label="Driver (opsional)" htmlFor={`${base}-driver`}>
        <SelectField id={`${base}-driver`} labelId={`${base}-driver-label`} value={driverId} placeholder="Semua Driver"
          options={[{ value: '', label: 'Semua Driver' }, ...drivers.map((d) => ({ value: String(d.id), label: d.name }))]}
          onChange={setDriverId} />
      </Field>
    </FormDialog>
  )
}
