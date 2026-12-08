import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Banner } from './Banner'
import { Button } from './Button'
import { Icon } from './Icon'

// Dialog konfirmasi bersama (05 Design System 2.8): S7 dan S11. Di mobile menjadi lembar bawah.
export function ConfirmDialog({
  title,
  children,
  confirmLabel,
  confirmHref,
  busyLabel = 'Memproses...',
  cancelLabel = 'Batal',
  tone = 'primary',
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  title: string
  children: ReactNode
  // Tanpa onConfirm, dialog hanya berisi pesan dan satu tombol tutup (S7 Sudah Selesai, Sudah Dibatalkan).
  confirmLabel?: string
  // Aksi utama berupa tautan tab baru (mis. membuka chat Telegram).
  confirmHref?: string
  busyLabel?: string
  cancelLabel?: string
  tone?: 'primary' | 'danger'
  busy: boolean
  error: string | null
  onConfirm?: () => void
  onCancel: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  // Dibaca saat render pertama, sebelum autoFocus memindahkan fokus ke dalam dialog.
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
    // Fokus kembali ke tombol pembuka setelah dialog hilang dari DOM; selama modal terbuka, focus() di luar dialog diabaikan.
    return () => opener?.focus()
  }, [opener])

  const cancel = () => {
    if (!busy) onCancel()
  }

  return (
    <dialog
      ref={ref}
      className="detail confirm-dialog"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault()
        cancel()
      }}
    >
      <div className="detail__inner">
        <div className="session-dialog__head">
          <h2 id={titleId} className="detail__title">{title}</h2>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={cancel} disabled={busy}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <div className="confirm-dialog__body">{children}</div>
        {error && <Banner tone="danger" title="Belum Berhasil">{error}</Banner>}
        <div className="detail__actions confirm-dialog__actions">
          <Button onClick={cancel} disabled={busy} autoFocus>{cancelLabel}</Button>
          {confirmHref && <a className={`btn btn--${tone}`} href={confirmHref} target="_blank" rel="noopener noreferrer">{confirmLabel}</a>}
          {onConfirm && (
            <Button variant={tone} onClick={onConfirm} disabled={busy} aria-busy={busy}>
              {busy ? (
                <>
                  <span className="spinner" aria-hidden="true" />
                  {busyLabel}
                </>
              ) : (
                confirmLabel
              )}
            </Button>
          )}
        </div>
      </div>
    </dialog>
  )
}
