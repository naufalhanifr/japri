import { useMemo, useState } from 'react'
import { deleteEmployee, fetchDivisions, fetchEmployees } from '../api/admin'
import type { EmployeeAccount } from '../api/types'
import { Banner } from '../components/Banner'
import { IconButton } from '../components/IconButton'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EmployeeFormDialog, ResetPasswordDialog } from '../components/EmployeeDialogs'
import { EmployeeImport } from '../components/EmployeeImport'
import { SelectField } from '../components/Fields'
import { FilterCard } from '../components/FilterCard'
import { Icon } from '../components/Icon'
import { Truncate } from '../components/Truncate'
import { Pagination } from '../components/Pagination'
import { useToast } from '../components/Toast'
import { useResource } from '../hooks/useResource'
import { usePageTitle } from '../hooks/usePageTitle'
import { NO_SORT, sortRows, type SortState } from '../lib/sort'
import { SortSelect, SortTh } from '../components/Sort'

const COLUMNS = [
  { key: 'npp', label: 'NPP' },
  { key: 'name', label: 'Nama' },
  { key: 'division', label: 'Divisi' },
  { key: 'password', label: 'Password' },
]
const COLUMN_CLASS: Record<string, string> = { password: 'col-status' }

const PAGE_SIZE = 10

type Pending = { kind: 'create' } | { kind: 'edit' | 'reset' | 'delete'; employee: EmployeeAccount }

// S15 Kelola Pegawai: tabel CRUD, atur ulang password, dan impor Excel (PRD 15, butir 13).
export function AdminEmployees() {
  usePageTitle('Kelola Pegawai')
  const employees = useResource('employees', fetchEmployees)
  const divisions = useResource('employee-divisions', fetchDivisions)
  const toast = useToast()
  const [query, setQuery] = useState('')
  const [division, setDivision] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<SortState>(NO_SORT)
  const onSort = (next: SortState) => { setSort(next); setPage(1) }
  const [pending, setPending] = useState<Pending | null>(null)
  const [importing, setImporting] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const divisionList = divisions.state.status === 'ready' ? divisions.state.data.items : []
  const divisionName = (id: number) => divisionList.find((d) => d.id === id)?.name ?? '-'
  const loaded = employees.state.status === 'ready' ? employees.state.data.items : null
  const all = useMemo(() => loaded ?? [], [loaded])
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return all.filter((e) => (!division || String(e.division_id) === division) && (!needle || e.display_name.toLowerCase().includes(needle) || e.npp.toLowerCase().includes(needle)))
  }, [all, query, division])
  const pageItems = sortRows(shown, sort, { npp: (e) => e.npp, name: (e) => e.display_name, division: (e) => divisionName(e.division_id), password: (e) => (e.must_change_password ? 'Sementara' : 'Sudah diganti') }).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const close = () => { setPending(null); setDeleteError(null) }
  const saved = (message: string) => { close(); toast(message); employees.reload() }

  const confirmDelete = async (employee: EmployeeAccount) => {
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteEmployee(employee.id)
      saved('Pegawai dihapus')
    } catch {
      setDeleteError('Pegawai belum dihapus. Coba lagi.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__head">
        <div className="page__titles">
          <h1 className="page__title">Kelola Pegawai</h1>
          <p className="page__lead">Tambah, ubah, atau hapus akun pegawai. Atur ulang password bila pegawai lupa.</p>
        </div>
        <div className="page__actions">
          <Button onClick={() => setImporting((v) => !v)} aria-expanded={importing}>Impor Excel</Button>
          <Button variant="primary" onClick={() => setPending({ kind: 'create' })}>Tambah Pegawai</Button>
        </div>
      </div>

      {importing && <EmployeeImport onClose={() => setImporting(false)} onImported={(created) => { setImporting(false); toast(`${created} pegawai ditambahkan`); employees.reload() }} />}

      {employees.state.status === 'loading' && <div className="skeleton skeleton--block" aria-busy="true" />}
      {employees.state.status === 'error' && (
        <Banner tone="danger" title="Pegawai Belum Bisa Dimuat" action={<Button onClick={employees.reload}>Coba Lagi</Button>}>
          Periksa koneksi, lalu coba lagi.
        </Banner>
      )}

      {employees.state.status === 'ready' && all.length === 0 && (
        <section className="state-panel state-panel--center">
          <span className="state-panel__icon"><Icon name="users" size={20} /></span>
          <h2 className="state-panel__title">Belum Ada Pegawai</h2>
          <p className="state-panel__body">Tambahkan pegawai atau impor dari Excel agar mereka bisa membuat pesanan.</p>
          <Button variant="primary" onClick={() => setPending({ kind: 'create' })}>Tambah Pegawai</Button>
        </section>
      )}

      {all.length > 0 && (
        <>
        <FilterCard label="Filter pegawai">
            <div className="field">
              <label className="field__label" htmlFor="employee-search">Cari</label>
              <input id="employee-search" className="field__input" type="search" placeholder="Cari nama atau NPP" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }} />
            </div>
            <div className="field">
              <label id="employee-division-label" className="field__label" htmlFor="employee-division">Divisi</label>
              <SelectField id="employee-division" labelId="employee-division-label" value={division} options={[{ value: '', label: 'Semua Divisi' }, ...divisionList.map((d) => ({ value: String(d.id), label: d.name }))]} placeholder="Semua Divisi" onChange={(v) => { setDivision(v); setPage(1) }} />
            </div>
        </FilterCard>
        <section className="panel" aria-labelledby="table-title">
          <h2 id="table-title" className="panel__title">Daftar Pegawai</h2>
          {shown.length === 0 ? (
            <p className="panel__empty">Tidak ada pegawai yang cocok dengan pencarian ini.</p>
          ) : (
            <>
              <div className="booking-table-wrap">
                <SortSelect columns={COLUMNS} sort={sort} onSort={onSort} />
                <table className="booking-table">
                  <thead>
                    <tr><th scope="col" className="col-no">No</th>{COLUMNS.map((column) => <SortTh key={column.key} column={column} sort={sort} onSort={onSort} className={COLUMN_CLASS[column.key]} />)}<th scope="col" className="col-aksi">Aksi</th></tr>
                  </thead>
                  <tbody>
                    {pageItems.map((employee, index) => (
                      <tr key={employee.id}>
                        <td data-label="No" className="col-no">{index + 1}</td>
                        <td data-label="NPP"><Truncate text={employee.npp} /></td>
                        <td data-label="Nama"><Truncate text={employee.display_name} /></td>
                        <td data-label="Divisi"><Truncate text={divisionName(employee.division_id)} /></td>
                        <td data-label="Password">{employee.must_change_password ? 'Sementara' : 'Sudah diganti'}</td>
                        <td data-label="Aksi" className="col-aksi">
                          <span className="booking-table__actions">
                            <IconButton icon="edit" label={`Ubah ${employee.display_name}`} onClick={() => setPending({ kind: 'edit', employee })} />
                            <IconButton icon="key" label={`Atur ulang password ${employee.display_name}`} onClick={() => setPending({ kind: 'reset', employee })} />
                            <IconButton icon="trash" tone="danger" label={`Hapus ${employee.display_name}`} onClick={() => setPending({ kind: 'delete', employee })} />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} pageSize={PAGE_SIZE} total={shown.length} itemsOnPage={pageItems.length} noun="pegawai" label="Halaman pegawai" onPage={setPage} />
            </>
          )}
        </section>
        </>
      )}

      {(pending?.kind === 'create' || pending?.kind === 'edit') && (
        <EmployeeFormDialog
          employee={pending.kind === 'edit' ? pending.employee : null}
          divisions={divisionList}
          onCancel={close}
          onSaved={(_, created) => saved(created ? 'Pegawai ditambahkan' : 'Pegawai diperbarui')}
        />
      )}
      {pending?.kind === 'reset' && <ResetPasswordDialog employee={pending.employee} onCancel={close} onDone={() => saved('Password diatur ulang')} />}
      {pending?.kind === 'delete' && (
        <ConfirmDialog title="Hapus Pegawai?" confirmLabel="Hapus Pegawai" busyLabel="Menghapus..." cancelLabel="Jangan Hapus" tone="danger" busy={deleting} error={deleteError} onConfirm={() => void confirmDelete(pending.employee)} onCancel={close}>
          <p>Akun dihapus dan tidak bisa login lagi. Riwayat pesanan tetap tersimpan atas nama pegawai.</p>
          <p><strong>{pending.employee.display_name}</strong><br />NPP {pending.employee.npp} · {divisionName(pending.employee.division_id)}</p>
        </ConfirmDialog>
      )}
    </main>
  )
}
