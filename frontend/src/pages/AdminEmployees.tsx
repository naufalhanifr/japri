import { useState, type FormEvent } from 'react'
import { createEmployee, fetchDivisions, fetchEmployees, importEmployees } from '../api/admin'
import { ApiError } from '../api/client'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { DestinationManager } from '../components/DestinationManager'
import { useResource } from '../hooks/useResource'

export function AdminEmployees() {
  const employees = useResource('employees', fetchEmployees)
  const divisions = useResource('employee-divisions', fetchDivisions)
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [division, setDivision] = useState('')
  const [password, setPassword] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [failure, setFailure] = useState('')

  async function submit(event: FormEvent) {
    event.preventDefault()
    setBusy(true); setFailure(''); setMessage('')
    try {
      await createEmployee({ email: email.trim(), display_name: name.trim(), division_id: Number(division), temporary_password: password })
      setEmail(''); setName(''); setDivision(''); setPassword('')
      setMessage('Pegawai ditambahkan.'); employees.reload()
    } catch { setFailure('Pegawai belum ditambahkan. Periksa isian dan coba lagi.') } finally { setBusy(false) }
  }

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file) return
    const form = event.currentTarget
    setBusy(true); setFailure(''); setMessage('')
    try {
      const result = await importEmployees(file)
      setMessage(`${result.created} pegawai ditambahkan.`); setFile(null); form.reset(); employees.reload()
    } catch (error) {
      const rows = error instanceof ApiError && Array.isArray(error.details)
        ? error.details.flatMap((item: unknown) => typeof item === 'object' && item !== null && 'row' in item && typeof item.row === 'number' ? [item.row] : [])
        : []
      setFailure(rows.length ? `Impor ditolak. Periksa baris ${[...new Set(rows)].join(', ')}.` : 'Impor belum berhasil. Periksa file dan coba lagi.')
    } finally { setBusy(false) }
  }

  return <main id="main" className="page" tabIndex={-1}>
    <h1 className="page__title">Kelola Pegawai</h1>
    {message && <Banner tone="info" title="Berhasil">{message}</Banner>}
    {failure && <Banner tone="danger" title="Belum tersimpan">{failure}</Banner>}
    <section className="panel">
      <h2 className="panel__title">Tambah pegawai</h2>
      <form className="booking-form__fields" onSubmit={submit}>
        <label className="field">Nama<input className="field__input" value={name} maxLength={100} required onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Email<input className="field__input" type="email" value={email} maxLength={254} required onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="field">Divisi<select aria-label="Divisi" className="field__input" value={division} required onChange={(e) => setDivision(e.target.value)}><option value="">Pilih divisi</option>{divisions.state.status === 'ready' && divisions.state.data.items.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        {divisions.state.status === 'error' && <Button onClick={divisions.reload}>Muat ulang divisi</Button>}
        <label className="field">Kata sandi sementara<input className="field__input" type="password" autoComplete="new-password" minLength={12} maxLength={1024} value={password} required onChange={(e) => setPassword(e.target.value)} /></label>
        <Button type="submit" variant="primary" disabled={busy}>Tambah pegawai</Button>
      </form>
    </section>
    <section className="panel">
      <h2 className="panel__title">Impor pegawai</h2>
      <a className="text-link" href="/api/admin/employees/import-template">Unduh template Excel</a>
      <form className="booking-form__fields" onSubmit={upload} noValidate>
        <label className="field">File Excel<input className="field__input" type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <Button type="submit" variant="primary" disabled={busy || !file || file.size > 2 * 1024 * 1024}>Impor</Button>
        {file && file.size > 2 * 1024 * 1024 && <p className="form-error">Ukuran file maksimal 2 MB.</p>}
      </form>
    </section>
    <section className="panel">
      <h2 className="panel__title">Daftar pegawai</h2>
      {employees.state.status === 'loading' && <p>Memuat pegawai...</p>}
      {employees.state.status === 'error' && <Button onClick={employees.reload}>Muat ulang pegawai</Button>}
      {employees.state.status === 'ready' && (employees.state.data.items.length ? <ul>{employees.state.data.items.map((item) => <li key={item.id}>{item.display_name} · {item.email} · {divisions.state.status === 'ready' ? divisions.state.data.items.find((d) => d.id === item.division_id)?.name ?? '-' : '-'}</li>)}</ul> : <p>Belum ada pegawai.</p>)}
    </section>
    {divisions.state.status === 'ready' && <DestinationManager divisions={divisions.state.data.items} />}
  </main>
}
