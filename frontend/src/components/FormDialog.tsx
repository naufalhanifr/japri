import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Banner } from './Banner'
import { Button } from './Button'
import { Icon } from './Icon'

// Dialog berisi form (tambah/ubah): kerangka yang sama dengan S9 Form driver. Fokus kembali ke pembukanya saat ditutup.
export function FormDialog({
  title,
  submitLabel,
  busy,
  failure,
  onSubmit,
  onCancel,
  children,
}: {
  title: string
  submitLabel: string
  busy: boolean
  // Galat umum (bukan galat isian): tampil sebagai banner di atas form.
  failure: string | null
  onSubmit: () => void
  onCancel: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const [opener] = useState(() => (document.activeElement instanceof HTMLElement ? document.activeElement : null))

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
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
      onCancel={(event) => {
        event.preventDefault()
        cancel()
      }}
    >
      <form
        className="detail__inner driver-form"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          if (!busy) onSubmit()
        }}
      >
        <div className="session-dialog__head">
          <h2 id={titleId} className="detail__title">{title}</h2>
          <button type="button" className="icon-button" aria-label="Tutup" onClick={cancel} disabled={busy}>
            <Icon name="close" size={16} />
          </button>
        </div>
        {failure && <Banner tone="danger" title="Belum tersimpan">{failure}</Banner>}
        {children}
        <div className="detail__actions confirm-dialog__actions">
          <Button onClick={cancel} disabled={busy}>Batal</Button>
          <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>
            {busy ? <><span className="spinner" aria-hidden="true" />Menyimpan...</> : submitLabel}
          </Button>
        </div>
      </form>
    </dialog>
  )
}
