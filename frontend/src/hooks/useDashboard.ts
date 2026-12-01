import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiError, isAbortError } from '../api/client'
import { fetchDashboard } from '../api/public'
import type { DashboardData } from '../api/types'
import { POLL_INTERVAL_MS } from '../config'
import { createPoller, type Poller } from '../lib/poller'

export type DashboardState =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; data: DashboardData; stale: ApiError | null }

const LOADING: DashboardState = { status: 'loading' }

export function toApiError(error: unknown): ApiError {
  return error instanceof ApiError ? error : new ApiError('network', 'Tidak bisa terhubung ke server.')
}

interface Options {
  intervalMs?: number
  fetcher?: typeof fetchDashboard
}

export function useDashboard(options: Options = {}) {
  const { intervalMs = POLL_INTERVAL_MS, fetcher = fetchDashboard } = options
  const [state, setState] = useState<DashboardState>(LOADING)
  const pollerRef = useRef<Poller | null>(null)

  useEffect(() => {
    const poller = createPoller({
      intervalMs,
      task: async (signal) => {
        try {
          const data = await fetcher(signal)
          if (signal.aborted) return
          setState({ status: 'ready', data, stale: null })
        } catch (caught) {
          if (isAbortError(caught) || signal.aborted) return
          const error = toApiError(caught)
          setState((prev) => (prev.status === 'ready' ? { ...prev, stale: error } : { status: 'error', error }))
          return error.kind === 'rate_limited' ? (error.retryAfterMs ?? undefined) : undefined
        }
      },
    })
    pollerRef.current = poller
    poller.start()
    return () => {
      poller.stop()
      pollerRef.current = null
    }
  }, [intervalMs, fetcher])

  const retry = useCallback(() => {
    setState((prev) => (prev.status === 'error' ? LOADING : prev))
    pollerRef.current?.refresh()
  }, [])

  return useMemo(() => ({ state, retry }), [state, retry])
}
