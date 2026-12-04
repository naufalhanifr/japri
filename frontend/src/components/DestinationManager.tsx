import { useState, type FormEvent } from 'react'
import { createDestinationOption, fetchDestinationOptions, updateDestinationOption, type DestinationKind } from '../api/admin'
import { useResource } from '../hooks/useResource'
import { Banner } from './Banner'
import { Button } from './Button'

export function DestinationManager({ divisions }: { divisions: { id: number; name: string }[] }) {
  const [division, setDivision] = useState('')
  const [kind, setKind] = useState<DestinationKind>('category')
  const [editing, setEditing] = useState<number | null>(null)
  const [name, setName] = useState('')
  const [newName, setNewName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const options = useResource(`manage-options:${division}:${kind}`, (signal) => division ? fetchDestinationOptions(kind, division, signal) : Promise.resolve({ items: [] }))
  async function change(id: number, changes: { name?: string; is_active?: boolean }) {
    setBusy(true); setError(false)
    try { await updateDestinationOption(kind, id, changes); setEditing(null); options.reload() }
    catch { setError(true) } finally { setBusy(false) }
  }
  function submit(event: FormEvent) { event.preventDefault(); if (editing !== null && name.trim()) void change(editing, { name: name.trim() }) }
  async function add(event: FormEvent) {
    event.preventDefault()
    if (!division || !newName.trim()) return
    setBusy(true); setError(false)
    try { await createDestinationOption(kind, division, newName.trim()); setNewName(''); options.reload() }
    catch { setError(true) } finally { setBusy(false) }
  }
  return <section className="panel">
    <h2 className="panel__title">Kelola pilihan tujuan</h2>
    <label className="field">Divisi pilihan<select aria-label="Divisi pilihan" className="field__input" value={division} onChange={(e) => { setDivision(e.target.value); setEditing(null) }}><option value="">Pilih divisi</option>{divisions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    <label className="field">Jenis pilihan<select aria-label="Jenis pilihan" className="field__input" value={kind} onChange={(e) => { setKind(e.target.value as DestinationKind); setEditing(null) }}><option value="category">Kategori</option><option value="location">Lokasi</option></select></label>
    {division && <form onSubmit={add}><label>Nama pilihan baru<input className="field__input" value={newName} onChange={(e) => setNewName(e.target.value)} maxLength={kind === 'category' ? 100 : 200} required /></label><Button type="submit" disabled={busy}>Tambah pilihan</Button></form>}
    {error && <Banner tone="danger" title="Belum tersimpan">Periksa pilihan dan coba lagi.</Banner>}
    {options.state.status === 'error' && <Button onClick={options.reload}>Muat ulang pilihan</Button>}
    {division && options.state.status === 'ready' && (options.state.data.items.length === 0 ? <p>Belum ada pilihan aktif.</p> : <ul>{options.state.data.items.map((item) => <li key={item.id}>
      {editing === item.id ? <form onSubmit={submit}><label>Nama pilihan<input className="field__input" value={name} onChange={(e) => setName(e.target.value)} maxLength={kind === 'category' ? 100 : 200} required /></label><Button type="submit" disabled={busy}>Simpan</Button><Button onClick={() => setEditing(null)}>Batal</Button></form> : <><span>{item.name}</span> <Button onClick={() => { setEditing(item.id); setName(item.name) }}>Ubah nama</Button> <Button disabled={busy} onClick={() => void change(item.id, { is_active: false })}>Nonaktifkan</Button></>}
    </li>)}</ul>)}
  </section>
}
