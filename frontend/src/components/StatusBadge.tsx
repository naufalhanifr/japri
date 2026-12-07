export type StatusKind =
  | 'sedang_jalan' | 'standby' | 'cuti'
  | 'berjalan' | 'terjadwal' | 'selesai' | 'dibatalkan' | 'overdue'
  | 'aktif' | 'nonaktif' | 'terhubung' | 'belum_terhubung'
  | 'menunggu_konfirmasi' | 'pesan_terkirim' | 'pesan_gagal' | 'pesan_menunggu' | 'pesan_tidak_dikirim'

// Lencana hanya teks (gelombang 2, butir 32); judul memakai Title Case (butir 29).
const LABELS: Record<StatusKind, string> = {
  sedang_jalan: 'Sedang Jalan',
  standby: 'Standby',
  cuti: 'Cuti',
  berjalan: 'Sedang Jalan',
  terjadwal: 'Terkonfirmasi',
  selesai: 'Selesai',
  dibatalkan: 'Dibatalkan',
  overdue: 'Melewati Jam Selesai',
  aktif: 'Aktif',
  nonaktif: 'Nonaktif',
  terhubung: 'Terhubung',
  belum_terhubung: 'Belum Terhubung',
  menunggu_konfirmasi: 'Menunggu Konfirmasi',
  pesan_terkirim: 'Terkirim',
  pesan_gagal: 'Gagal',
  pesan_menunggu: 'Menunggu',
  pesan_tidak_dikirim: 'Tidak Dikirim',
}

// `label` menimpa teks bawaan hanya untuk tempat yang punya istilah sendiri, misalnya Riwayat.
export function StatusBadge({ kind, label }: { kind: StatusKind; label?: string }) {
  return <span className={`badge badge--${kind}`}>{label ?? LABELS[kind]}</span>
}
