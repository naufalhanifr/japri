import { Truncate } from './Truncate'
import { useId, useState, type FormEvent } from 'react'
import { importEmployees } from '../api/admin'
import { ApiError } from '../api/client'
import { Banner } from './Banner'
import { Button } from './Button'
import { Field } from './Fields'

const MAX_BYTES = 2_000_000

interface Problem { row: number | null; message: string }

// S15 Impor Excel: semua baris dibuat atau tidak ada sama sekali; baris pertama yang bermasalah dilaporkan.
export function EmployeeImport({ onImported, onClose }: { onImported: (created: number) => void; onClose: () => void }) {
  const base = useId()
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<Problem | null>(null)
  const [failed, setFailed] = useState(false)
  const tooBig = file !== null && file.size > MAX_BYTES

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (!file || tooBig || busy) return
    setBusy(true)
    setProblem(null)
    setFailed(false)
    try {
      const result = await importEmployees(file)
      onImported(result.created)
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'validation') {
        const first = Array.isArray(error.details) ? error.details.find((item: unknown) => typeof item === 'object' && item !== null && 'row' in item) : null
        setProblem({ row: first && typeof first.row === 'number' && first.row > 0 ? first.row : null, message: error.message })
      } else setFailed(true)
      setBusy(false)
    }
  }

  return (
    <section className="panel" aria-labelledby={`${base}-title`}>
      <div className="section__titles">
        <h2 id={`${base}-title`} className="panel__title">Impor dari Excel</h2>
        <p className="section__desc">Template: npp, nama, divisi, kata sandi sementara. Maksimal 2 MB dan 1.000 baris. Semua baris ditolak bila ada satu baris bermasalah.</p>
      </div>
      <a className="text-link" href="/api/admin/employees/import-template" download>Unduh Template Excel</a>
      {failed && <Banner tone="danger" title="Impor Belum Berhasil">Impor belum berhasil. Periksa koneksi, lalu coba lagi.</Banner>}
      {problem && (
        <>
          <Banner tone="danger" title="Impor Ditolak">Tidak ada akun yang dibuat. Perbaiki file, lalu unggah ulang.</Banner>
          <div className="booking-table-wrap">
            <table className="booking-table">
              <thead><tr><th scope="col" className="col-no">Baris</th><th scope="col">Masalah</th></tr></thead>
              <tbody><tr><td data-label="Baris" className="col-no">{problem.row ?? 'File'}</td><td data-label="Masalah"><Truncate text={problem.message} /></td></tr></tbody>
            </table>
          </div>
        </>
      )}
      <form className="profile-form" onSubmit={submit}>
        <Field label="File Excel" htmlFor={`${base}-file`}>
          <input id={`${base}-file`} className="field__input" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" aria-invalid={tooBig ? true : undefined} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setProblem(null) }} />
          {tooBig && <p className="form-error">Ukuran file maksimal 2 MB.</p>}
        </Field>
        <div className="detail__actions">
          <Button type="submit" variant="primary" disabled={busy || !file || tooBig} aria-busy={busy}>
            {busy ? <><span className="spinner" aria-hidden="true" />Mengimpor...</> : 'Impor Pegawai'}
          </Button>
          <Button onClick={onClose} disabled={busy}>Tutup</Button>
        </div>
      </form>
    </section>
  )
}
