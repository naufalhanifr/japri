import { useMemo, useState } from 'react'
import { deleteCategory, fetchCategories, fetchDivisions } from '../api/admin'
import { Banner } from '../components/Banner'
import { IconButton } from '../components/IconButton'
import { Button } from '../components/Button'
import { CategoryFormDialog, type CategoryRow } from '../components/CategoryFormDialog'
import { ConfirmDialog } from '../components/ConfirmDialog'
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
  { key: 'name', label: 'Kategori Tujuan' },
  { key: 'division', label: 'Divisi' },
]

const PAGE_SIZE = 10

type Pending = { kind: 'create' } | { kind: 'edit' | 'delete'; category: CategoryRow }

// S16 Kelola Kategori Tujuan: kategori per divisi, dipilih pegawai dan admin saat membuat booking (PRD 15, butir 14-15).
export function AdminCategories() {
  usePageTitle('Kelola Kategori Tujuan')
  const toast = useToast()
  const data = useResource('categories', async (signal) => {
    const { items: divisions } = await fetchDivisions(signal)
    const lists = await Promise.all(divisions.map((d) => fetchCategories(d.id, signal)))
    return { divisions, categories: lists.flatMap((list, i) => list.items.map((item): CategoryRow => ({ id: item.id, name: item.name, division_id: divisions[i].id }))) }
  })
  const [query, setQuery] = useState('')
  const [division, setDivision] = useState('')
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState<SortState>(NO_SORT)
  const onSort = (next: SortState) => { setSort(next); setPage(1) }
  const [pending, setPending] = useState<Pending | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const loaded = data.state.status === 'ready' ? data.state.data : null
  const divisions = loaded?.divisions ?? []
  const divisionName = (id: number) => divisions.find((d) => d.id === id)?.name ?? '-'
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return (loaded?.categories ?? []).filter((c) => (!division || String(c.division_id) === division) && (!needle || c.name.toLowerCase().includes(needle)))
  }, [loaded, query, division])
  const pageItems = sortRows(shown, sort, { name: (c) => c.name, division: (c) => divisionName(c.division_id) }).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  const close = () => { setPending(null); setDeleteError(null) }
  const saved = (message: string) => { close(); toast(message); data.reload() }

  const confirmDelete = async (category: CategoryRow) => {
    setDeleting(true)
    setDeleteError(null)
    try {
      await deleteCategory(category.id)
      saved('Kategori dihapus')
    } catch {
      setDeleteError('Kategori belum dihapus. Coba lagi.')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__head">
        <div className="page__titles">
          <h1 className="page__title">Kelola Kategori Tujuan</h1>
          <p className="page__lead">Kategori dipilih pegawai saat membuat pesanan. Batas mingguan dihitung per kategori.</p>
        </div>
        <div className="page__actions">
          <Button variant="primary" onClick={() => setPending({ kind: 'create' })} disabled={!loaded}>Tambah Kategori</Button>
        </div>
      </div>

      {data.state.status === 'loading' && <div className="skeleton skeleton--block" aria-busy="true" />}
      {data.state.status === 'error' && (
        <Banner tone="danger" title="Kategori Belum Bisa Dimuat" action={<Button onClick={data.reload}>Coba Lagi</Button>}>
          Periksa koneksi, lalu coba lagi.
        </Banner>
      )}

      {loaded && loaded.categories.length === 0 && (
        <section className="state-panel state-panel--center">
          <span className="state-panel__icon"><Icon name="tag" size={20} /></span>
          <h2 className="state-panel__title">Belum Ada Kategori Tujuan</h2>
          <p className="state-panel__body">Tambahkan kategori untuk tiap divisi agar pegawai bisa membuat pesanan.</p>
          <Button variant="primary" onClick={() => setPending({ kind: 'create' })}>Tambah Kategori</Button>
        </section>
      )}

      {loaded && loaded.categories.length > 0 && (
        <>
        <FilterCard label="Filter kategori">
            <div className="field">
              <label className="field__label" htmlFor="category-search">Cari</label>
              <input id="category-search" className="field__input" type="search" placeholder="Cari kategori" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1) }} />
            </div>
            <div className="field">
              <label id="category-division-label" className="field__label" htmlFor="category-division">Divisi</label>
              <SelectField id="category-division" labelId="category-division-label" value={division} options={[{ value: '', label: 'Semua Divisi' }, ...divisions.map((d) => ({ value: String(d.id), label: d.name }))]} placeholder="Semua Divisi" onChange={(v) => { setDivision(v); setPage(1) }} />
            </div>
        </FilterCard>
        <section className="panel" aria-labelledby="table-title">
          <h2 id="table-title" className="panel__title">Daftar Kategori Tujuan</h2>
          {shown.length === 0 ? (
            <p className="panel__empty">Tidak ada kategori yang cocok dengan pencarian ini.</p>
          ) : (
            <>
              <div className="booking-table-wrap">
                <SortSelect columns={COLUMNS} sort={sort} onSort={onSort} />
                <table className="booking-table">
                  <thead><tr><th scope="col" className="col-no">No</th>{COLUMNS.map((column) => <SortTh key={column.key} column={column} sort={sort} onSort={onSort} />)}<th scope="col" className="col-aksi">Aksi</th></tr></thead>
                  <tbody>
                    {pageItems.map((category, index) => (
                      <tr key={category.id}>
                        <td data-label="No" className="col-no">{index + 1}</td>
                        <td data-label="Kategori Tujuan"><Truncate text={category.name} /></td>
                        <td data-label="Divisi"><Truncate text={divisionName(category.division_id)} /></td>
                        <td data-label="Aksi" className="col-aksi">
                          <span className="booking-table__actions">
                            <IconButton icon="edit" label={`Ubah ${category.name}`} onClick={() => setPending({ kind: 'edit', category })} />
                            <IconButton icon="trash" tone="danger" label={`Hapus ${category.name}`} onClick={() => setPending({ kind: 'delete', category })} />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination page={page} pageSize={PAGE_SIZE} total={shown.length} itemsOnPage={pageItems.length} noun="kategori" label="Halaman kategori" onPage={setPage} />
            </>
          )}
        </section>
        </>
      )}

      {(pending?.kind === 'create' || pending?.kind === 'edit') && (
        <CategoryFormDialog
          category={pending.kind === 'edit' ? pending.category : null}
          divisions={divisions}
          onCancel={close}
          onSaved={(created) => saved(created ? 'Kategori ditambahkan' : 'Kategori diperbarui')}
        />
      )}
      {pending?.kind === 'delete' && (
        <ConfirmDialog title="Hapus Kategori?" confirmLabel="Hapus Kategori" busyLabel="Menghapus..." cancelLabel="Jangan Hapus" tone="danger" busy={deleting} error={deleteError} onConfirm={() => void confirmDelete(pending.category)} onCancel={close}>
          <p>Kategori dihapus dari pilihan pesanan. Pesanan lama tetap menampilkan kategorinya.</p>
          <p><strong>{pending.category.name}</strong><br />{divisionName(pending.category.division_id)}</p>
        </ConfirmDialog>
      )}
    </main>
  )
}
