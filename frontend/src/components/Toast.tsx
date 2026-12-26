import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Icon, type IconName } from './Icon'

// Jenis Toast di 05 Design System 2.4.
export type ToastKind = 'success' | 'error' | 'info'

interface ToastItem {
  id: number
  message: string
  kind: ToastKind
}

const ICONS: Record<ToastKind, IconName> = { success: 'done', error: 'overdue', info: 'info' }

type Show = ((message: string, kind?: ToastKind) => void) & { clear: () => void }
const ToastContext = createContext<Show>(Object.assign(() => {}, { clear: () => {} }))

export const TOAST_DURATION_MS = 5000

export function useToast() {
  return useContext(ToastContext)
}

let nextId = 1

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const dismiss = useCallback((id: number) => setItems((list) => list.filter((t) => t.id !== id)), [])
  const show = useCallback(
    (message: string, kind: ToastKind = 'success') => setItems([{ id: nextId++, message, kind }]),
    [],
  )
  const value = useMemo(() => Object.assign(show, { clear: () => setItems([]) }), [show])

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="toast-region" role="status" aria-live="polite">
        {items.map((item) => (
          <ToastView key={item.id} item={item} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

function ToastView({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  useEffect(() => {
    const timer = setTimeout(() => onDismiss(item.id), TOAST_DURATION_MS)
    return () => clearTimeout(timer)
  }, [item.id, onDismiss])

  return (
    <div className={`toast toast--${item.kind}`}>
      <Icon name={ICONS[item.kind]} size={16} />
      <span>{item.message}</span>
      <button type="button" className="toast__close" onClick={() => onDismiss(item.id)} aria-label="Tutup pemberitahuan">
        <Icon name="close" size={14} />
      </button>
    </div>
  )
}
