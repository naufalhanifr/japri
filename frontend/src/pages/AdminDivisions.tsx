import { useState } from 'react'
import { deleteDivision, fetchDivisionList, type Division } from '../api/admin'
import { ApiError } from '../api/client'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { FilterCard } from '../components/FilterCard'
import { Pagination } from '../components/Pagination'
import { Truncate } from '../components/Truncate'
import { PAGE_SIZE } from '../config'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { DivisionFormDialog } from '../components/DivisionFormDialog'
import { Icon } from '../components/Icon'
import { IconButton } from '../components/IconButton'
import { useToast } from '../components/Toast'
import { usePageTitle } from '../hooks/usePageTitle'
import { useResource } from '../hooks/useResource'
import { NO_SORT, sortRows, type SortState } from '../lib/sort'
import { SortSelect, SortTh } from '../components/Sort'

const COLUMNS = [
  { key: 'name', label: 'Divisi' },
  { key: 'employees', label: 'Pegawai Aktif' },
]
const COLUMN_CLASS: Record<string, string> = { employees: 'col-num' }

type Pending = { kind: 'create' } | { kind: 'edit' | 'delete' | 'blocked'; division: Division }

// Kelola Divisi (ARD 37 R4): nama divisi dan hapus. Divisi yang masih punya pegawai aktif tidak bisa dihapus.
export function AdminDivisions() {
  usePageTitle('Kelola Divisi')
  const toast = useToast()
  const data = useResource('divisions-all', fetchDivisionList)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<SortState>(NO_SORT)
  const onSort = (next: SortState) => { setSort(next); setPage(1) }
  const [pending, setPending] = useState<Pending | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const items = data.state.status === 'ready' ? data.state.data.items : null

  const close = () => { setPending(null); setDeleteError(null) }
  const saved = (message: string) => { close(); toast(message); data.reload() }

  const confirmDelete = async (division: Division) => {
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteDivision(division.id)
      saved('Divisi dihapus')
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'division_has_employees') setPending({ kind: 'blocked', division })
      else setDeleteError('Divisi belum dihapus. Coba lagi.')
    } finally {
      setDeleting(false)
    }
  }

  const needle = query.trim().toLowerCase()
  const shown = (items ?? []).filter((item) => item.name.toLowerCase().includes(needle))
  const current = Math.min(page, Math.max(1, Math.ceil(shown.length / PAGE_SIZE)))
  const pageItems = sortRows(shown, sort, { name: (d) => d.name, employees: (d) => d.employee_count }).slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__head">
        <div className="page__titles">
          <h1 className="page__title">Kelola Divisi</h1>
          <p className="page__lead">Divisi dipakai pegawai, katalog kategori, dan riwayat pesanan.</p>
        </div>
        <div className="page__actions">
          <Button variant="primary" onClick={() => setPending({ kind: 'create' })} disabled={!items}>Tambah Divisi</Button>
        </div>
      </div>

      {data.state.status === 'loading' && <div className="skeleton skeleton--block" aria-busy="true" />}
      {data.state.status === 'error' && (
        <Banner tone="danger" title="Divisi Belum Bisa Dimuat" action={<Button onClick={data.reload}>Coba Lagi</Button>}>
          Periksa koneksi, lalu coba lagi.
        </Banner>
      )}

      {items && items.length === 0 && (
        <section className="state-panel state-panel--center">
          <span className="state-panel__icon"><Icon name="users" size={20} /></span>
          <h2 className="state-panel__title">Belum Ada Divisi</h2>
          <p className="state-panel__body">Tambahkan divisi sebelum mengisi pegawai.</p>
          <Button variant="primary" onClick={() => setPending({ kind: 'create' })}>Tambah Divisi</Button>
        </section>
      )}

      {items && items.length > 0 && (
        <>
        <FilterCard label="Filter divisi">
          <div className="field">
            <label className="field__label" htmlFor="division-search">Cari</label>
            <input id="division-search" className="field__input" type="search" placeholder="Cari Divisi" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }} />
          </div>
        </FilterCard>
        <section className="panel" aria-labelledby="table-title">
          <h2 id="table-title" className="panel__title">Daftar Divisi</h2>
          <div className="booking-table-wrap">
            <SortSelect columns={COLUMNS} sort={sort} onSort={onSort} />
            <table className="booking-table">
              <thead><tr><th scope="col" className="col-no">No</th>{COLUMNS.map((column) => <SortTh key={column.key} column={column} sort={sort} onSort={onSort} className={COLUMN_CLASS[column.key]} />)}<th scope="col" className="col-aksi">Aksi</th></tr></thead>
              <tbody>
                {pageItems.map((division, index) => (
                  <tr key={division.id}>
                    <td data-label="No" className="col-no">{(current - 1) * PAGE_SIZE + index + 1}</td>
                    <td data-label="Divisi"><Truncate text={division.name} /></td>
                    <td data-label="Pegawai Aktif" className="col-num">{division.employee_count}</td>
                    <td data-label="Aksi" className="col-aksi">
                      <span className="booking-table__actions">
                        <IconButton icon="edit" label={`Ubah ${division.name}`} onClick={() => setPending({ kind: 'edit', division })} />
                        <IconButton icon="trash" tone="danger" label={`Hapus ${division.name}`} onClick={() => setPending({ kind: 'delete', division })} />
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {shown.length === 0
            ? <p className="panel__empty">Tidak ada divisi yang cocok dengan pencarian ini.</p>
            : <Pagination page={current} pageSize={PAGE_SIZE} total={shown.length} itemsOnPage={pageItems.length} noun="divisi" label="Halaman divisi" onPage={setPage} />}
        </section>
        </>
      )}

      {(pending?.kind === 'create' || pending?.kind === 'edit') && (
        <DivisionFormDialog
          division={pending.kind === 'edit' ? pending.division : null}
          onCancel={close}
          onSaved={(created) => saved(created ? 'Divisi ditambahkan' : 'Divisi diperbarui')}
        />
      )}
      {pending?.kind === 'delete' && (
        <ConfirmDialog title={`Hapus divisi ${pending.division.name}?`} confirmLabel="Hapus" busyLabel="Menghapus..." cancelLabel="Batal" tone="danger" busy={deleting} error={deleteError} onConfirm={() => void confirmDelete(pending.division)} onCancel={close}>
          <p>Divisi yang masih punya pegawai aktif tidak bisa dihapus. Pindahkan pegawainya dulu.</p>
        </ConfirmDialog>
      )}
      {pending?.kind === 'blocked' && (
        <ConfirmDialog title={`Divisi ${pending.division.name} belum bisa dihapus`} cancelLabel="Mengerti" busy={false} error={null} onCancel={close}>
          <p>Masih ada {pending.division.employee_count} pegawai aktif di divisi ini. Pindahkan pegawai ke divisi lain dulu.</p>
        </ConfirmDialog>
      )}
    </main>
  )
}
