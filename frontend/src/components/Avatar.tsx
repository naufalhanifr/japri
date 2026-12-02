import type { DriverState } from '../api/types'
import { initials } from '../lib/format'

// `state` mewarnai lingkaran seperti lencana keadaannya: Standby hijau, Cuti merah, Sedang Jalan netral.
export function Avatar({ name, state }: { name: string; state?: DriverState | null }) {
  const tone = state === 'standby' || state === 'cuti' ? ` avatar--${state}` : ''
  return <span className={`avatar${tone}`} aria-hidden="true">{initials(name)}</span>
}
