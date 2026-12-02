import { getJson } from './client'
import type { DashboardData } from './types'

// Dashboard selalu hari ini: tanpa date, from, atau to (ARD bagian 15, butir 2).
export function fetchDashboard(signal: AbortSignal): Promise<DashboardData> {
  return getJson<DashboardData>('/api/public/dashboard', undefined, signal)
}
