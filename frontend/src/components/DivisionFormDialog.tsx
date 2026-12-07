import { useId, useState } from 'react'
import { createDivision, updateDivision, type Division } from '../api/admin'
import { ApiError } from '../api/client'
import { Field, FieldError } from './Fields'
import { FormDialog } from './FormDialog'
import { Switch } from './Switch'

// Dialog tambah dan ubah divisi (R4). Nonaktif hanya bisa diubah di sini bila pegawai aktifnya nol (server menolak selainnya).
export function DivisionFormDialog({ division, onSaved, onCancel }: {
  division: Division | null
  onSaved: (created: boolean) => void
  onCancel: () => void
}) {
  const base = useId()
  const [name, setName] = useState(division?.name ?? '')
  const [active, setActive] = useState(division?.is_active ?? true)
  const [error, setError] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setError(null)
    setFailure(null)
    if (!name.trim()) return setError('Nama divisi wajib diisi.')
    setBusy(true)
    try {
      if (division) await updateDivision(division.id, { name: name.trim(), is_active: active })
      else await createDivision(name.trim())
      onSaved(!division)
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'division_exists') setError('Nama divisi sudah dipakai.')
      else if (caught instanceof ApiError && caught.code === 'division_has_employees') setFailure(`Divisi masih dipakai ${division?.employee_count ?? 0} pegawai aktif. Pindahkan pegawai dulu.`)
      else setFailure('Divisi belum tersimpan. Isian Anda tetap ada. Coba lagi.')
      setBusy(false)
    }
  }

  return (
    <FormDialog title={division ? 'Ubah Divisi' : 'Tambah Divisi'} submitLabel="Simpan divisi" busy={busy} failure={failure} onSubmit={submit} onCancel={onCancel}>
      <Field label="Nama divisi" htmlFor={`${base}-name`}>
        <input id={`${base}-name`} className="field__input" value={name} maxLength={100} placeholder="Contoh: SDMUK (dulu SDM)" autoFocus autoComplete="off" aria-invalid={error ? true : undefined} aria-describedby={error ? `${base}-error` : undefined} onChange={(e) => setName(e.target.value)} />
        <p className="field__hint">Ganti nama mempertahankan id divisi, jadi riwayat ikut nama baru.</p>
        {error && <FieldError id={`${base}-error`}>{error}</FieldError>}
      </Field>
      {division && (
        <div className="telegram-card__row">
          <span id={`${base}-active`}>Aktif</span>
          <Switch checked={active} labelId={`${base}-active`} onChange={setActive} />
        </div>
      )}
    </FormDialog>
  )
}
