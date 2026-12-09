import { useEffect, useId, useRef, useState } from 'react'
import { createTelegramLink, type TelegramLink } from '../api/admin'
import { ApiError } from '../api/client'
import type { AdminDriver } from '../api/types'
import { linkValidHours } from '../lib/drivers'
import { Avatar } from './Avatar'
import { Banner } from './Banner'
import { Button } from './Button'
import { StatusBadge } from './StatusBadge'
import { Popup } from './Popup'

type Step =
  | { kind: 'confirm' }
  | { kind: 'creating' }
  | { kind: 'failed' }
  | { kind: 'inactive' }
  | { kind: 'ready'; link: TelegramLink; hours: number; copied: 'link' | 'code' | null }

// S10. Driver yang sudah terhubung lewat konfirmasi Hubungkan ulang dulu; yang belum langsung dibuatkan tautan.
export function TelegramLinkDialog({ driver, onClose }: { driver: AdminDriver; onClose: () => void }) {
  const relink = driver.telegram.linked
  const [step, setStep] = useState<Step>({ kind: relink ? 'confirm' : 'creating' })
  const started = useRef(false)

  const create = async () => {
    setStep({ kind: 'creating' })
    try {
      const link = await createTelegramLink(driver.id)
      setStep({ kind: 'ready', link, hours: linkValidHours(link.expires_at, Date.now()), copied: null })
    } catch (error) {
      // 422 driver_inactive: driver dinonaktifkan (mungkin oleh admin lain), mencoba lagi tidak berguna.
      setStep({ kind: error instanceof ApiError && error.code === 'driver_inactive' ? 'inactive' : 'failed' })
    }
  }

  useEffect(() => {
    // Sekali saja: StrictMode menjalankan efek dua kali, dan tiap POST menghanguskan kode sebelumnya.
    if (relink || started.current) return
    started.current = true
    void create()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const copy = async (which: 'link' | 'code', text: string, input: HTMLInputElement | null) => {
    try {
      await navigator.clipboard.writeText(text)
      setStep((current) => (current.kind === 'ready' ? { ...current, copied: which } : current))
    } catch {
      // Tanpa izin clipboard, teks dipilih agar admin bisa menyalin sendiri.
      input?.select()
    }
  }

  return (
    <Popup
      title={step.kind === 'confirm' ? 'Hubungkan Ulang Telegram' : 'Tautan Telegram'}
      subtitle={step.kind !== 'confirm' && `Driver: ${driver.name} · ${relink ? 'Terhubung' : 'Belum terhubung'}`}
      className="confirm-dialog"
      busy={step.kind === 'creating'}
      onClose={onClose}
    >
      <div className="popup__form telegram-link">
        {step.kind === 'confirm' && (
          <>
            <div className="telegram-link__driver">
              <Avatar name={driver.name} />
              <span className="telegram-link__name">{driver.name}</span>
              <StatusBadge kind="terhubung" />
            </div>
            <p className="confirm-dialog__body">
              Hubungkan ulang dipakai bila driver berganti akun Telegram. Setelah driver memakai tautan baru, akun Telegram
              yang lama diputus. Notifikasi pesanan berikutnya hanya ke akun baru.
            </p>
            <div className="detail__actions">
              <Button onClick={onClose} autoFocus>Batal</Button>
              <Button variant="primary" onClick={() => void create()}>Buat Tautan Hubungkan Ulang</Button>
            </div>
          </>
        )}

        {step.kind === 'creating' && (
          <div className="detail__actions">
            <Button disabled>Batal</Button>
            <Button variant="primary" disabled aria-busy>
              <span className="spinner" aria-hidden="true" />
              Membuat tautan...
            </Button>
          </div>
        )}

        {step.kind === 'failed' && (
          <>
            <Banner tone="danger" title="Tautan Belum Bisa Dibuat">Tautan belum bisa dibuat. Coba lagi.</Banner>
            <div className="detail__actions">
              <Button onClick={onClose}>Tutup</Button>
              <Button variant="primary" onClick={() => void create()} autoFocus>Coba Lagi</Button>
            </div>
          </>
        )}

        {step.kind === 'inactive' && (
          <>
            <Banner tone="danger" title="Tautan Belum Bisa Dibuat">Driver ini sudah dinonaktifkan, jadi tautan tidak bisa dibuat.</Banner>
            <div className="detail__actions">
              <Button onClick={onClose} autoFocus>Tutup</Button>
            </div>
          </>
        )}

        {step.kind === 'ready' && (
          <ReadyLink link={step.link} hours={step.hours} copied={step.copied} onCopy={copy} onRenew={() => void create()} onDone={onClose} />
        )}
      </div>
    </Popup>
  )
}

function ReadyLink({
  link,
  hours,
  copied,
  onCopy,
  onRenew,
  onDone,
}: {
  link: TelegramLink
  hours: number
  copied: 'link' | 'code' | null
  onCopy: (which: 'link' | 'code', text: string, input: HTMLInputElement | null) => void
  onRenew: () => void
  onDone: () => void
}) {
  const linkId = useId()
  const codeId = useId()
  const linkRef = useRef<HTMLInputElement>(null)
  const codeRef = useRef<HTMLInputElement>(null)

  return (
    <>
      <div role="status">
        {copied && (
          <Banner tone="success" title="Tersalin">
            {copied === 'link' ? 'Tautan tersalin.' : 'Kode tersalin.'} Kirim ke driver lewat chat biasa.
          </Banner>
        )}
      </div>

      {link.deep_link && (
        <div className="field">
          <label className="field__label" htmlFor={linkId}>Tautan untuk Driver</label>
          <div className="copy-field">
            <input ref={linkRef} id={linkId} className="field__input" value={link.deep_link} readOnly onFocus={(e) => e.target.select()} />
            <Button onClick={() => onCopy('link', link.deep_link!, linkRef.current)}>{copied === 'link' ? 'Tersalin' : 'Salin'}</Button>
          </div>
        </div>
      )}

      <div className="field">
        <label className="field__label" htmlFor={codeId}>
          {link.deep_link ? 'Atau kode (bila tautan tidak terbuka)' : 'Kode'}
        </label>
        <div className="copy-field">
          <input ref={codeRef} id={codeId} className="field__input copy-field__code" value={link.code} readOnly onFocus={(e) => e.target.select()} />
          <Button onClick={() => onCopy('code', link.code, codeRef.current)}>{copied === 'code' ? 'Tersalin' : 'Salin'}</Button>
        </div>
      </div>

      {!copied && (
        <div className="telegram-link__steps">
          <h3 className="telegram-link__steps-title">Langkah Berikutnya</h3>
          <ol>
            <li>Kirim tautan ini ke driver lewat chat biasa. Sistem tidak mengirimnya.</li>
            <li>Minta driver membuka tautan, lalu menekan Start di Telegram.</li>
            <li>Status di daftar berubah menjadi Terhubung.</li>
          </ol>
          <p className="field__hint">
            Tautan berlaku {hours} jam dan hanya bisa dipakai sekali. Tautan dan kode ini hanya untuk satu driver. Token bot
            tidak pernah ditampilkan.
          </p>
        </div>
      )}

      <div className="detail__actions">
        <Button onClick={onRenew}>Buat Tautan Baru</Button>
        <Button variant="primary" onClick={onDone} autoFocus>Selesai</Button>
      </div>
    </>
  )
}
