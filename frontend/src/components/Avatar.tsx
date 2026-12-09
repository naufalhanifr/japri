import { initials } from '../lib/format'

// Avatar driver abu-abu di semua tempat (PRD 20 V11); keadaan driver dibaca dari lencananya.
export function Avatar({ name }: { name: string }) {
  return <span className="avatar avatar--driver" aria-hidden="true">{initials(name)}</span>
}
