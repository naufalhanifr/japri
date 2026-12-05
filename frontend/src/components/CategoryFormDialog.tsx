import { useId, useState } from 'react'
import { createCategory, renameCategory } from '../api/admin'
import { ApiError } from '../api/client'
import { Field, FieldError, SelectField } from './Fields'
import { FormDialog } from './FormDialog'

export interface CategoryRow { id: number; name: string; division_id: number }

// S16 Dialog tambah dan ubah kategori. Divisi tidak bisa dipindah saat mengubah (server hanya menerima nama).
export function CategoryFormDialog({ category, divisions, onSaved, onCancel }: {
  category: CategoryRow | null
  divisions: { id: number; name: string }[]
  onSaved: (created: boolean) => void
  onCancel: () => void
}) {
  const base = useId()
  const [division, setDivision] = useState(category ? String(category.division_id) : '')
  const [name, setName] = useState(category?.name ?? '')
  const [errors, setErrors] = useState<{ division?: string; name?: string }>({})
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)

  const submit = async () => {
    const found: typeof errors = {}
    if (!division) found.division = 'Pilih divisi.'
    if (!name.trim()) found.name = 'Nama kategori wajib diisi.'
    setErrors(found)
    setFailure(null)
    if (Object.keys(found).length > 0) return
    setBusy(true)
    try {
      if (category) await renameCategory(category.id, name.trim())
      else await createCategory(Number(division), name.trim())
      onSaved(!category)
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) setErrors({ name: 'Nama kategori sudah dipakai di divisi ini.' })
      else setFailure('Kategori belum tersimpan. Isian Anda tetap ada. Coba lagi.')
      setBusy(false)
    }
  }

  return (
    <FormDialog title={category ? 'Ubah Kategori Tujuan' : 'Tambah Kategori Tujuan'} submitLabel="Simpan kategori" busy={busy} failure={failure} onSubmit={submit} onCancel={onCancel}>
      <Field label="Divisi" htmlFor={`${base}-division`}>
        {category ? (
          <input id={`${base}-division`} className="field__input" value={divisions.find((d) => d.id === category.division_id)?.name ?? '-'} readOnly />
        ) : (
          <SelectField id={`${base}-division`} labelId={`${base}-division-label`} invalid={Boolean(errors.division)} describedBy={errors.division ? `${base}-division-error` : undefined} value={division} options={divisions.map((d) => ({ value: String(d.id), label: d.name }))} placeholder="Pilih divisi" onChange={setDivision} />
        )}
        {errors.division && <FieldError id={`${base}-division-error`}>{errors.division}</FieldError>}
      </Field>
      <Field label="Nama kategori" htmlFor={`${base}-name`}>
        <input id={`${base}-name`} className="field__input" value={name} maxLength={100} placeholder="Contoh: Operasional" autoFocus autoComplete="off" aria-invalid={errors.name ? true : undefined} aria-describedby={errors.name ? `${base}-name-error` : undefined} onChange={(e) => setName(e.target.value)} />
        {errors.name && <FieldError id={`${base}-name-error`}>{errors.name}</FieldError>}
      </Field>
    </FormDialog>
  )
}
