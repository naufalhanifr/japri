import type { ReactNode } from 'react'

// Filter tabel selalu di kartu sendiri, terpisah dari tabelnya (PRD 19 U3); tombol sejajar dengan filter (U4).
export function FilterCard({ label, actions, children }: { label: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel filter-card" aria-label={label}>
      <div className="filters">{children}</div>
      {actions && <div className="filter-card__actions">{actions}</div>}
    </section>
  )
}
