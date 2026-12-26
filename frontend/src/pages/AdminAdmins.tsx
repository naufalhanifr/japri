import { useId, useState } from 'react'
import { fetchAdmins, resetAdminPassword, updateAdmin, type AdminAccount } from '../api/admin'
import { ApiError } from '../api/client'
import { AdminAccountFormDialog } from '../components/AdminAccountFormDialog'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { FilterCard } from '../components/FilterCard'
import { Pagination } from '../components/Pagination'
import { Truncate } from '../components/Truncate'
import { PAGE_SIZE } from '../config'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { FormDialog } from '../components/FormDialog'
import { IconButton } from '../components/IconButton'
import { Popup } from '../components/Popup'
import { PasswordField } from '../components/PasswordField'
import { Field, FieldError } from '../components/Fields'
import { PASSWORD_MIN, passwordFormatError } from '../components/PasswordChangeForm'
import { useToast } from '../components/Toast'
import { usePageTitle } from '../hooks/usePageTitle'
import { useResource } from '../hooks/useResource'
import { NO_SORT, sortRows, type SortState } from '../lib/sort'
import { SortSelect, SortTh } from '../components/Sort'

const COLUMNS = [
  { key: 'name', label: 'Nama' },
  { key: 'email', label: 'Email' },
  { key: 'role', label: 'Peran' },
  { key: 'status', label: 'Status' },
]
const COLUMN_CLASS: Record<string, string> = { status: 'col-status' }

type Pending =
  | { kind: 'create' }
  | { kind: 'edit'; admin: AdminAccount }
  | { kind: 'reset'; admin: AdminAccount }
  | { kind: 'deactivate'; admin: AdminAccount }
  | { kind: 'self'; admin: AdminAccount }

const roleLabel = (admin: AdminAccount) => (admin.is_superadmin ? 'Superadmin' : 'Admin')

// Kelola Admin (PRD 17 S8). Hanya superadmin; menu dan rutenya disembunyikan untuk yang lain.
export function AdminAdmins() {
  usePageTitle('Kelola Admin')
  const toast = useToast()
  const data = useResource('admins', fetchAdmins)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<SortState>(NO_SORT)
  const onSort = (next: SortState) => { setSort(next); setPage(1) }
  const [pending, setPending] = useState<Pending | null>(null)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // Sandi sementara admin baru: hanya tampil sekali, tidak disimpan di mana pun.
  const [shown, setShown] = useState<string | null>(null)
  const items = data.state.status === 'ready' ? data.state.data.items : null

  const close = () => {
    setPending(null)
    setFailure(null)
  }
  const saved = (message: string) => {
    close()
    toast(message)
    data.reload()
  }

  const setActive = async (admin: AdminAccount, active: boolean) => {
    setBusy(true)
    setFailure(null)
    try {
      await updateAdmin(admin.id, { is_active: active })
      saved(active ? `${admin.display_name} diaktifkan` : `${admin.display_name} dinonaktifkan`)
    } catch (caught) {
      setFailure(caught instanceof ApiError && caught.code === 'self_deactivate'
        ? 'Anda tidak bisa menonaktifkan akun sendiri.'
        : 'Status admin belum berubah. Coba lagi.')
    } finally {
      setBusy(false)
    }
  }

  const needle = query.trim().toLowerCase()
  const matches = (items ?? []).filter((item) => `${item.display_name} ${item.email}`.toLowerCase().includes(needle))
  const current = Math.min(page, Math.max(1, Math.ceil(matches.length / PAGE_SIZE)))
  const pageItems = sortRows(matches, sort, { name: (a) => a.display_name, email: (a) => a.email, role: roleLabel, status: (a) => (a.is_active ? 'Aktif' : 'Nonaktif') }).slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__head">
        <div className="page__titles">
          <h1 className="page__title">Kelola Admin</h1>
          <p className="page__lead">Superadmin bisa melihat, menambah, mengubah, menonaktifkan admin, dan mengatur ulang password. Tercatat di audit.</p>
        </div>
        <div className="page__actions">
          <Button variant="primary" onClick={() => setPending({ kind: 'create' })} disabled={!items}>Tambah Admin</Button>
        </div>
      </div>

      {data.state.status === 'loading' && <div className="skeleton skeleton--block" aria-busy="true" />}
      {data.state.status === 'error' && (
        <Banner tone="danger" title="Admin Belum Bisa Dimuat" action={<Button onClick={data.reload}>Coba Lagi</Button>}>
          Periksa koneksi, lalu coba lagi.
        </Banner>
      )}

      {items && (
        <>
        <FilterCard label="Filter admin">
          <div className="field">
            <label className="field__label" htmlFor="admin-search">Cari</label>
            <input id="admin-search" className="field__input" type="search" placeholder="Cari Admin" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }} />
          </div>
        </FilterCard>
        <section className="panel" aria-labelledby="table-title">
          <h2 id="table-title" className="panel__title">Daftar Admin</h2>
          <div className="booking-table-wrap">
            <SortSelect columns={COLUMNS} sort={sort} onSort={onSort} />
            <table className="booking-table">
              <thead>
                <tr>
                  <th scope="col" className="col-no">No</th>{COLUMNS.map((column) => <SortTh key={column.key} column={column} sort={sort} onSort={onSort} className={COLUMN_CLASS[column.key]} />)}<th scope="col" className="col-aksi">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((admin, index) => (
                  <tr key={admin.id}>
                    <td data-label="No" className="col-no">{(current - 1) * PAGE_SIZE + index + 1}</td>
                    <td data-label="Nama"><Truncate text={`${admin.display_name}${admin.is_self ? ' (Anda)' : ''}`} /></td>
                    <td data-label="Email"><Truncate text={admin.email} /></td>
                    <td data-label="Peran">{roleLabel(admin)}</td>
                    <td data-label="Status">{admin.is_active ? 'Aktif' : 'Nonaktif'}</td>
                    <td data-label="Aksi" className="col-aksi">
                      <span className="booking-table__actions">
                        <IconButton icon="edit" label={`Ubah ${admin.display_name}`} onClick={() => setPending({ kind: 'edit', admin })} />
                        <IconButton icon="key" label={`Atur Ulang Password ${admin.display_name}`} onClick={() => setPending({ kind: 'reset', admin })} />
                        {admin.is_active ? (
                          <IconButton icon="close" tone="danger" label={`Nonaktifkan ${admin.display_name}`}
                            onClick={() => setPending(admin.is_self ? { kind: 'self', admin } : { kind: 'deactivate', admin })} />
                        ) : (
                          <IconButton icon="check" label={`Aktifkan ${admin.display_name}`} onClick={() => void setActive(admin, true)} />
                        )}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {matches.length === 0
            ? <p className="panel__empty">Tidak ada admin yang cocok dengan pencarian ini.</p>
            : <Pagination page={current} pageSize={PAGE_SIZE} total={matches.length} itemsOnPage={pageItems.length} noun="admin" label="Halaman admin" onPage={setPage} />}
        </section>
        </>
      )}

      {pending?.kind === 'create' && (
        <AdminAccountFormDialog admin={null} onCancel={close} onSaved={(temporaryPassword) => {
          close()
          if (temporaryPassword) setShown(temporaryPassword)
          data.reload()
        }} />
      )}
      {pending?.kind === 'edit' && (
        <AdminAccountFormDialog admin={pending.admin} onCancel={close} onSaved={() => saved('Admin diperbarui')} />
      )}
      {pending?.kind === 'reset' && (
        <ResetPasswordDialog admin={pending.admin} onCancel={close} onDone={() => { close(); toast('Password diatur ulang') }} />
      )}
      {pending?.kind === 'deactivate' && (
        <ConfirmDialog title={`Nonaktifkan Admin ${pending.admin.display_name}?`} confirmLabel="Nonaktifkan" busyLabel="Menonaktifkan..." cancelLabel="Batal" tone="danger" busy={busy} error={failure}
          onConfirm={() => void setActive(pending.admin, false)} onCancel={close}>
          <p>Admin ini tidak bisa masuk sampai diaktifkan lagi. Tercatat di audit.</p>
        </ConfirmDialog>
      )}
      {pending?.kind === 'self' && (
        <ConfirmDialog title="Anda tidak bisa menonaktifkan akun sendiri" busy={false} error={null} onCancel={close}>
          <p>Minta superadmin lain untuk menonaktifkan akun ini.</p>
        </ConfirmDialog>
      )}
      {shown && <TemporaryPasswordDialog password={shown} onDone={() => setShown(null)} />}
    </main>
  )
}

// Hanya tampil sekali: Escape dan klik latar tidak menutupnya, supaya password tidak hilang tanpa sengaja.
function TemporaryPasswordDialog({ password, onDone }: { password: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = () => { void navigator.clipboard?.writeText(password).then(() => setCopied(true), () => {}) }
  return (
    <Popup title="Password Sementara Admin Baru" className="confirm-dialog" cancelable={false} onClose={onDone}>
      <div className="confirm-dialog__body">
        <p>Password ini hanya tampil sekali. Berikan kepada admin, lalu minta diganti saat login pertama.</p>
        <p className="booking-summary__title"><code>{password}</code></p>
      </div>
      <div role="status">{copied && <Banner tone="success" title="Tersalin">Password tersalin.</Banner>}</div>
      <div className="detail__actions">
        <Button onClick={copy}>{copied ? 'Tersalin' : 'Salin'}</Button>
        <Button variant="primary" onClick={onDone} autoFocus>Selesai</Button>
      </div>
    </Popup>
  )
}

function ResetPasswordDialog({ admin, onCancel, onDone }: { admin: AdminAccount; onCancel: () => void; onDone: () => void }) {
  const base = useId()
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setFailure(null)
    const invalid = passwordFormatError(password) ?? (password.length < PASSWORD_MIN ? `Password minimal ${PASSWORD_MIN} karakter.` : undefined)
    if (invalid) {
      setError(invalid)
      return
    }
    setError(null)
    setBusy(true)
    try {
      await resetAdminPassword(admin.id, password)
      onDone()
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'password_invalid') setError(`Password minimal ${PASSWORD_MIN} karakter.`)
      else setFailure('Password belum diatur ulang. Coba lagi.')
      setBusy(false)
    }
  }

  return (
    <FormDialog title={`Atur Ulang Password ${admin.display_name}`} submitLabel="Atur Ulang" busy={busy} failure={failure} onSubmit={() => void submit()} onCancel={onCancel}>
      <p>Password lama tidak bisa dipakai lagi. Tercatat di audit. Admin harus mengganti password ini saat login.</p>
      <Field label="Password Sementara Baru" htmlFor={`${base}-password`}>
        <PasswordField id={`${base}-password`} value={password} autoComplete="new-password" invalid={Boolean(error)} describedBy={error ? `${base}-password-error` : undefined} onChange={setPassword} />
        {error && <FieldError id={`${base}-password-error`}>{error}</FieldError>}
      </Field>
    </FormDialog>
  )
}
