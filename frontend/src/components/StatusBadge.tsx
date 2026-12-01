import { Icon, type IconName } from './Icon'

export type StatusKind =
  | 'sedang_jalan' | 'standby' | 'cuti'
  | 'berjalan' | 'terjadwal' | 'selesai' | 'dibatalkan' | 'overdue'
  | 'aktif' | 'nonaktif' | 'terhubung' | 'belum_terhubung'
  | 'menunggu_konfirmasi' | 'pesan_terkirim' | 'pesan_gagal' | 'pesan_menunggu' | 'pesan_tidak_dikirim'

const META: Record<StatusKind, { label: string; icon: IconName }> = {
  sedang_jalan: { label: 'Sedang jalan', icon: 'running' },
  standby: { label: 'Standby', icon: 'standby' },
  cuti: { label: 'Cuti', icon: 'cuti' },
  berjalan: { label: 'Berjalan', icon: 'running' },
  terjadwal: { label: 'Terjadwal', icon: 'scheduled' },
  selesai: { label: 'Selesai', icon: 'done' },
  dibatalkan: { label: 'Dibatalkan', icon: 'cancelled' },
  overdue: { label: 'Melewati jam selesai', icon: 'overdue' },
  aktif: { label: 'Aktif', icon: 'done' },
  nonaktif: { label: 'Nonaktif', icon: 'blocked' },
  terhubung: { label: 'Terhubung', icon: 'link' },
  belum_terhubung: { label: 'Belum terhubung', icon: 'link' },
  menunggu_konfirmasi: { label: 'Menunggu konfirmasi', icon: 'scheduled' },
  pesan_terkirim: { label: 'Terkirim', icon: 'done' },
  pesan_gagal: { label: 'Gagal', icon: 'cancelled' },
  pesan_menunggu: { label: 'Menunggu', icon: 'scheduled' },
  pesan_tidak_dikirim: { label: 'Tidak dikirim', icon: 'blocked' },
}

// `label` menimpa teks bawaan hanya untuk tempat yang punya istilah sendiri, misalnya Riwayat.
export function StatusBadge({ kind, label: override }: { kind: StatusKind; label?: string }) {
  const { label: standard, icon } = META[kind]
  const label = override ?? standard
  return (
    <span className={`badge badge--${kind}`}>
      <Icon name={icon} size={14} />
      {label}
    </span>
  )
}
