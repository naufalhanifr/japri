import { SelectField } from './Fields'
import { Icon } from './Icon'
import type { SortColumn, SortState } from '../lib/sort'

// Kepala kolom yang bisa diurutkan (PRD 20 V7): klik pertama naik, klik lagi turun.
export function SortTh({ column, sort, onSort, className }: {
  column: SortColumn
  sort: SortState
  onSort: (sort: SortState) => void
  className?: string
}) {
  const order = sort.key === column.key ? sort.order : null
  return (
    <th scope="col" className={className} aria-sort={order === 'asc' ? 'ascending' : order === 'desc' ? 'descending' : undefined}>
      <button type="button" className={`sort-th${order ? ` is-${order}` : ''}`} onClick={() => onSort({ key: column.key, order: order === 'asc' ? 'desc' : 'asc' })}>
        <span className="sort-th__label">{column.label}</span>
        <Icon name={order ? 'chevron' : 'sort'} size={14} />
      </button>
    </th>
  )
}

// Di HP kepala tabel disembunyikan, jadi urutan dipilih di sini.
export function SortSelect({ columns, sort, onSort }: { columns: SortColumn[]; sort: SortState; onSort: (sort: SortState) => void }) {
  const options = columns.flatMap((column) => {
    const [asc, desc] = column.key === 'date' ? ['Terlama', 'Terbaru'] : ['Naik', 'Turun']
    return [
      { value: `${column.key}:asc`, label: `${column.label} (${asc})` },
      { value: `${column.key}:desc`, label: `${column.label} (${desc})` },
    ]
  })
  return (
    <div className="field sort-select">
      <label id="sort-label" className="field__label" htmlFor="sort">Urutkan</label>
      <SelectField id="sort" labelId="sort-label" value={sort.key ? `${sort.key}:${sort.order}` : ''} options={options} placeholder="Pilih Urutan"
        onChange={(value) => {
          const [key, order] = value.split(':')
          onSort({ key, order: order === 'desc' ? 'desc' : 'asc' })
        }} />
    </div>
  )
}
