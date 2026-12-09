import { type FormEvent, type ReactNode } from 'react'
import { Banner } from './Banner'
import { Button } from './Button'
import { Popup } from './Popup'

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
  return (
    <Popup title={title} className="confirm-dialog" busy={busy} onClose={onCancel}>
      <form
        className="popup__form driver-form"
        noValidate
        onSubmit={(event: FormEvent) => {
          event.preventDefault()
          if (!busy) onSubmit()
        }}
      >
        {failure && <Banner tone="danger" title="Belum Tersimpan">{failure}</Banner>}
        {children}
        <div className="detail__actions">
          <Button onClick={onCancel} disabled={busy}>Batal</Button>
          <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>
            {busy ? <><span className="spinner" aria-hidden="true" />Menyimpan...</> : submitLabel}
          </Button>
        </div>
      </form>
    </Popup>
  )
}
