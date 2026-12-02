import { Icon } from './Icon'

// Nomor halaman yang ditampilkan: pertama, terakhir, dan dua di sekitar halaman kini; celahnya diwakili null.
export function pageItems(page: number, last: number): (number | null)[] {
  const keep = new Set([1, last, page - 1, page, page + 1])
  const out: (number | null)[] = []
  for (let n = 1; n <= last; n++) {
    if (keep.has(n)) out.push(n)
    else if (out[out.length - 1] !== null) out.push(null)
  }
  return out
}

// Paginasi bernomor dengan panah saja, kecil (ARD bagian 17, butir 30).
export function Pagination({
  page,
  pageSize,
  total,
  itemsOnPage,
  noun,
  label,
  onPage,
}: {
  page: number
  pageSize: number
  total: number
  itemsOnPage: number
  noun: string
  label: string
  onPage: (page: number) => void
}) {
  const last = Math.max(1, Math.ceil(total / pageSize))
  const first = (page - 1) * pageSize + 1
  return (
    <nav className="pager" aria-label={label}>
      <p className="pager__info">
        {total === 0 ? `0 ${noun}` : `Menampilkan ${first}-${first + Math.max(itemsOnPage, 1) - 1} dari ${total} ${noun}`}
      </p>
      {last > 1 && (
        <div className="pager__buttons">
          <button type="button" className="pager__page pager__arrow" aria-label="Halaman sebelumnya" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            <Icon name="prev" size={16} />
          </button>
          {pageItems(page, last).map((n, i) =>
            n === null ? (
              <span key={`gap-${i}`} className="pager__gap" aria-hidden="true">…</span>
            ) : (
              <button
                key={n}
                type="button"
                className={`pager__page${n === page ? ' is-current' : ''}`}
                aria-label={`Halaman ${n}`}
                aria-current={n === page ? 'page' : undefined}
                onClick={() => n !== page && onPage(n)}
              >
                {n}
              </button>
            ),
          )}
          <button type="button" className="pager__page pager__arrow" aria-label="Halaman berikutnya" disabled={page >= last} onClick={() => onPage(page + 1)}>
            <Icon name="next" size={16} />
          </button>
        </div>
      )}
    </nav>
  )
}
