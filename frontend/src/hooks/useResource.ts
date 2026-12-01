import { useCallback, useEffect, useState } from 'react'
import { ApiError, isAbortError } from '../api/client'
import { toApiError } from './useDashboard'

export type ResourceState<T> =
  | { status: 'loading' }
  | { status: 'error'; error: ApiError }
  | { status: 'ready'; data: T }

// Satu kali ambil data per `key`. `reload` mengambil ulang tanpa kembali ke keadaan memuat.
export function useResource<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<{ key: string; value: ResourceState<T> }>({ key, value: { status: 'loading' } })

  useEffect(() => {
    const controller = new AbortController()
    load(controller.signal).then(
      (data) => setState({ key, value: { status: 'ready', data } }),
      (caught) => {
        if (isAbortError(caught) || controller.signal.aborted) return
        setState({ key, value: { status: 'error', error: toApiError(caught) } })
      },
    )
    return () => controller.abort()
    // `load` sengaja tidak jadi dependensi: pemanggil mengganti `key` bila sumbernya berubah.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const reload = useCallback(() => setAttempt((n) => n + 1), [])
  const value: ResourceState<T> = state.key === key ? state.value : { status: 'loading' }
  return { state: value, reload }
}
