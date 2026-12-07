import type { AdminBooking, AdminDriver, DashboardData, DriverCardData, PublicBooking, PublicDriver } from './api/types'

export const driver = (id: number, name = `Driver ${id}`): PublicDriver => ({
  id,
  name,
  vehicle_type: 'Toyota Avanza',
  vehicle_plate: `B ${1000 + id} XYZ`,
})

export function booking(overrides: Partial<PublicBooking> & { id: number }): PublicBooking {
  return {
    driver: driver(1),
    requester_name: 'Sari',
    division: 'Keuangan',
    destination: 'Bandara',
    notes: null,
    schedule_type: 'per_jam',
    start_at: '2026-11-24T09:00:00+07:00',
    end_at: '2026-11-24T11:00:00+07:00',
    status: 'terjadwal',
    overdue: false,
    completed_at: null,
    ...overrides,
  }
}

export const card = (id: number, overrides: Partial<DriverCardData> = {}): DriverCardData => ({
  driver: driver(id),
  state: 'standby',
  open_bookings_count: 0,
  current: null,
  running_count: 0,
  next: null,
  trips: [],
  trip_total: 0,
  ...overrides,
})

export function dashboard(overrides: Partial<DashboardData> = {}): DashboardData {
  return {
    generated_at: '2026-11-24T10:00:00+07:00',
    range: { start_date: '2026-11-24', end_date: '2026-11-24', includes_today: true },
    summary: { running: 1, standby: 1, on_leave: 0, total_trips: 2 },
    drivers: [card(1), card(2)],
    timeline: { start_date: '2026-11-24', end_date: '2026-11-24', items: [] },
    ...overrides,
  }
}

export const adminDriver = (id: number, overrides: Partial<AdminDriver> = {}): AdminDriver => ({
  id,
  name: `Driver ${id}`,
  vehicle_type: 'Toyota Avanza',
  vehicle_plate: `B ${1000 + id} XYZ`,
  is_active: true,
  is_on_leave: false,
  command_alias: `driver${id}`,
  state: 'standby',
  telegram: { linked: true, linked_at: '2026-11-20T09:00:00+07:00', display_name: null, username: null },
  open_bookings_count: 0,
  created_at: '2026-11-01T09:00:00+07:00',
  updated_at: '2026-11-01T09:00:00+07:00',
  ...overrides,
})

export const adminBooking = (id: number, overrides: Partial<AdminBooking> = {}): AdminBooking => ({
  ...booking({ id }),
  driver: { ...driver(1, 'Budi Santoso'), is_active: true },
  division_id: 1,
  requester_employee_id: 1,
  category_id: 1,
  location_id: 1,
  status: 'terjadwal',
  status_label: 'Terkonfirmasi',
  source: 'web',
  ack_at: null,
  cancelled_by: null,
  cancel_reason: null,
  created_by: { id: 1, name: 'Admin' },
  created_at: '2026-11-24T08:00:00+07:00',
  updated_at: '2026-11-24T08:00:00+07:00',
  completed_at: null,
  cancelled_at: null,
  telegram: null,
  ...overrides,
})
