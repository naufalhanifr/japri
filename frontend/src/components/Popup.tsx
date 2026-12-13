import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { escapeHandled } from '../lib/escapeGuard'
import { Icon } from './Icon'

// Kerangka semua pop up (PRD 20 V6): judul, tombol tutup, isi, lalu `.detail__actions` dengan tombol utama terakhir.
// Fokus kembali ke pembukanya saat ditutup.
export function Popup({
  title,
  subtitle,
  className = '',
  closeLabel = 'Tutup',
  busy = false,
  cancelable = true,
  backdropCloses = false,
  onClose,
  children,
}: {
  title: string
  subtitle?: ReactNode
  className?: string
  closeLabel?: string
  // Selama sibuk, pop up tidak bisa ditutup.
  busy?: boolean
  // false: Escape diabaikan (Sesi Berakhir).
  cancelable?: boolean
  backdropCloses?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // Dibaca saat render pertama, sebelum autoFocus memindahkan fokus ke dalam dialog.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    // Selama modal terbuka, focus() di luar dialog diabaikan, jadi fokus dikembalikan saat dialog hilang.
    return () => opener?.focus()
  }, [opener])

  const close = () => {
    if (!busy) onClose()
  }

  return (
    <dialog
      ref={ref}
      className={`detail ${className}`.trim()}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault()
        if (cancelable && !escapeHandled()) close()
      }}
      onClick={backdropCloses ? (event) => { if (event.target === event.currentTarget) close() } : undefined}
    >
      <div className="detail__inner">
        <div className="detail__top">
          <div>
            <h2 id={titleId} className="detail__title">{title}</h2>
            {subtitle && <p className="field__hint">{subtitle}</p>}
          </div>
          <button type="button" className="icon-button" aria-label={closeLabel} onClick={close} disabled={busy}>
            <Icon name="close" size={16} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
