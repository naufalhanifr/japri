export interface PublicDriver {
  id: number
  name: string
  vehicle_type: string
  vehicle_plate: string
}

// Halaman publik juga memuat pesanan menunggu konfirmasi (PRD 20 V1).
export type BookingStatus = 'menunggu_konfirmasi' | 'terjadwal' | 'berjalan' | 'selesai' | 'dibatalkan'
export type DriverState = 'sedang_jalan' | 'standby' | 'cuti'

export interface PublicBooking {
  id: number
  driver: PublicDriver
  requester_name: string
  division: string
  destination: string
  // Hanya API admin, pegawai, dan driver.
  category_name?: string | null
  notes: string | null
  schedule_type: 'per_jam' | 'full_day'
  start_at: string
  // null: jam selesai belum diketahui (booking tetap Berjalan sampai driver menutupnya).
  end_at: string | null
  status: BookingStatus
  overdue: boolean
  // Selesai sebenarnya (R6); null bila belum selesai.
  completed_at: string | null
  // Jam per hari (PRD 17 S4). Kosong: pakai start_at sampai end_at.
  segments?: { start_at: string; end_at: string }[]
}

export interface DriverCardData {
  driver: PublicDriver
  state: DriverState | null
  open_bookings_count: number
  current: PublicBooking | null
  running_count: number | null
  next: PublicBooking | null
  // Perjalanan driver hari ini, terbaru di atas; null bila rentang tidak memuat hari ini (ARD bagian 17, E2 dan E3).
  trips: PublicBooking[] | null
  trip_total: number | null
  // Aktif, tertaut Telegram, tidak Cuti. Dashboard publik tidak memberi alasannya.
  bookable?: boolean
}

export interface DashboardData {
  generated_at: string
  range: { start_date: string; end_date: string; includes_today: boolean }
  summary: {
    running: number | null
    standby: number | null
    on_leave: number | null
    total_trips: number
  }
  drivers: DriverCardData[]
  // Kontak Grab Bisnis untuk pengunjung; null atau tidak ada bila belum diatur.
  grab_contact?: { display_name: string } | null
  timeline: {
    start_date: string
    end_date: string
    items: { driver_id: number; bookings: PublicBooking[] }[]
  }
}

export interface AdminProfile {
  id: number
  email: string
  display_name: string
  is_superadmin: boolean
  // Dari /api/admin/me dan login: sandi sementara wajib diganti.
  must_change_password?: boolean
  // Dari GET/PATCH /api/admin/profile.
  telegram_link?: string | null
  is_grab_contact?: boolean
}

export interface EmployeeProfile {
  id: number
  npp: string
  display_name: string
  division_id: number
  must_change_password: boolean
}

// Akun driver (PRD 19 U1): tanpa NPP dan tanpa nomor telepon.
export interface DriverProfile {
  id: number
  display_name: string
  vehicle_type: string
  vehicle_plate: string
  must_change_password: boolean
}

// Baris daftar pegawai untuk admin (Kelola Pegawai).
export interface EmployeeAccount extends EmployeeProfile {
  is_active: boolean
}

export interface AdminDriver {
  id: number
  earliest_start_time?: string | null
  name: string
  vehicle_type: string
  vehicle_plate: string
  is_active: boolean
  is_on_leave: boolean
  command_alias: string
  // NPP driver tidak pernah dikirim balik; hanya penanda sudah punya akun login.
  has_login?: boolean
  state: DriverState | null
  telegram: { linked: boolean; linked_at: string | null; display_name: string | null; username: string | null }
  open_bookings_count: number
  created_at: string
  updated_at: string
}

export interface AdminDriversData {
  items: AdminDriver[]
  summary: { running: number; standby: number; on_leave: number }
}

export type AdminBookingStatus = BookingStatus

export interface AdminBooking extends Omit<PublicBooking, 'status' | 'driver'> {
  requester_employee_id?: number | null
  category_id?: number | null
  location_id?: number | null
  driver: PublicDriver & { is_active: boolean }
  division_id: number
  status: AdminBookingStatus
  status_label: string
  source: 'web' | 'telegram_group'
  ack_at: string | null
  cancelled_by: 'admin' | 'driver' | null
  // Hanya ada di API admin, tidak pernah di halaman publik.
  cancel_reason: string | null
  created_by: { id: number; name: string; role?: 'admin' | 'employee' } | null
  created_at: string
  updated_at: string
  completed_at: string | null
  cancelled_at: string | null
  telegram: { status: string; error_code: string | null } | null
  // Jam per hari (PRD 17 S4); null untuk pesanan satu hari dan pesanan lama.
  day_slots?: { date: string; start: string; end: string }[] | null
  // Daftar pesanan memberi satu baris per tanggal (PRD 20 V5); start_at dan end_at tetap milik pesanan asli.
  row_date?: string
  row_start_at?: string
  row_end_at?: string | null
}

export interface AdminBookingsPage {
  items: AdminBooking[]
  page: number
  page_size: number
  total: number
}

export type TelegramMessageStatus = 'pending' | 'sent' | 'failed' | 'skipped'

export interface TelegramMessage {
  id: number
  kind: string
  status: TelegramMessageStatus
  error_code: string | null
  error_detail: string | null
  attempts: number
  to_group: boolean
  recipient?: 'driver' | 'group' | 'admin'
  admin?: { id: number; name: string } | null
  driver: { id: number; name: string } | null
  booking: { id: number; destination: string; start_at: string } | null
  created_at: string
  sent_at: string | null
}

export interface TelegramMessagesPage {
  items: TelegramMessage[]
  page: number
  page_size: number
  total: number
  failed_count: number
}
