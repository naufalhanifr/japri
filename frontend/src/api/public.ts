import { getJson } from './client'
import type { DashboardData, OpenBookingsData } from './types'

// Dashboard selalu hari ini: tanpa date, from, atau to (ARD bagian 15, butir 2).
export function fetchDashboard(signal: AbortSignal): Promise<DashboardData> {
  return getJson<DashboardData>('/api/public/dashboard', undefined, signal)
}

export function fetchOpenBookings(driverId: number, signal: AbortSignal): Promise<OpenBookingsData> {
  return getJson<OpenBookingsData>(`/api/public/drivers/${driverId}/open-bookings`, undefined, signal)
}
