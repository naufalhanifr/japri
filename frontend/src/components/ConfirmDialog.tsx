import { type ReactNode } from 'react'
import { Banner } from './Banner'
import { Button } from './Button'
import { Popup } from './Popup'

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
  return (
    <Popup title={title} className="confirm-dialog" busy={busy} onClose={onCancel}>
      <div className="confirm-dialog__body">{children}</div>
      {error && <Banner tone="danger" title="Belum Berhasil">{error}</Banner>}
      <div className="detail__actions">
        <Button onClick={onCancel} disabled={busy} autoFocus>{cancelLabel}</Button>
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
    </Popup>
  )
}
