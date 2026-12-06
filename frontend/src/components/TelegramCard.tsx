import { useId, useState } from 'react'
import { ApiError } from '../api/client'
import { createTelegramLinkCode, fetchAdminTelegram, setTelegramNotify, unlinkAdminTelegram } from '../api/account'
import { useResource } from '../hooks/useResource'
import { formatClock, formatLongDate, wibParts } from '../lib/date'
import { Banner } from './Banner'
import { Button } from './Button'
import { ConfirmDialog } from './ConfirmDialog'
import { StatusBadge } from './StatusBadge'
import { Switch } from './Switch'
import { useToast } from './Toast'

type Code = { code: string; deep_link: string; expires_at: string }

// Profil Admin: tautkan akun Telegram untuk /booking dan salinan notifikasi (S20).
export function TelegramCard() {
  const toast = useToast()
  const status = useResource('admin-telegram', (signal) => fetchAdminTelegram(signal))
  const labelId = useId()
  const [code, setCode] = useState<Code | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmUnlink, setConfirmUnlink] = useState(false)
  const [now] = useState(() => Date.now())

  const run = async (task: () => Promise<unknown>, failed: string) => {
    setBusy(true)
    setError(null)
    try {
      await task()
      return true
    } catch (caught) {
      setError(caught instanceof ApiError && caught.kind === 'rate_limited' ? 'Terlalu banyak percobaan. Coba lagi nanti.' : failed)
      return false
    } finally {
      setBusy(false)
    }
  }

  const makeCode = () => run(async () => setCode(await createTelegramLinkCode()), 'Kode belum bisa dibuat. Coba lagi.')
  const unlink = async () => {
    if (await run(unlinkAdminTelegram, 'Tautan belum bisa diputuskan. Coba lagi.')) {
      setConfirmUnlink(false)
      setCode(null)
      status.reload()
      toast('Tautan Telegram diputuskan')
    }
  }
  const notify = async (next: boolean) => {
    if (await run(() => setTelegramNotify(next), 'Pengaturan belum tersimpan. Coba lagi.')) {
      status.reload()
      toast('Pengaturan disimpan')
    }
  }

  if (status.state.status === 'loading') return <p className="field__hint" aria-busy="true">Memuat status Telegram...</p>
  if (status.state.status === 'error') {
    return <Banner tone="danger" title="Status Telegram belum bisa dimuat" action={<Button onClick={status.reload}>Coba lagi</Button>}>Coba lagi sebentar lagi.</Banner>
  }
  const telegram = status.state.data
  const expired = code !== null && new Date(code.expires_at).getTime() <= now
  const until = code ? `${formatLongDate(wibParts(code.expires_at).date)} pukul ${formatClock(code.expires_at)}` : ''

  return (
    <div className="telegram-card">
      {error && <Banner tone="danger" title="Belum berhasil">{error}</Banner>}
      <div className="telegram-card__row">
        <p>Status</p>
        <StatusBadge kind={telegram.linked ? 'terhubung' : 'belum_terhubung'} />
      </div>

      {telegram.linked ? (
        <>
          <p className="field__hint">Kirim /booking ke bot di chat pribadi untuk membuka form Booking lewat tautan sekali pakai.</p>
          <div className="telegram-card__row">
            <span id={labelId}>Terima notifikasi booking dari pegawai</span>
            <Switch checked={telegram.notify_employee_bookings} disabled={busy} labelId={labelId} onChange={(next) => void notify(next)} />
          </div>
          <div className="telegram-card__actions">
            <Button className="btn--danger-line" disabled={busy} onClick={() => setConfirmUnlink(true)}>Putuskan tautan</Button>
          </div>
        </>
      ) : (
        <>
          {code && !expired ? (
            <>
              <ol className="field__hint">
                <li>Buka bot{telegram.bot_username ? ` @${telegram.bot_username}` : ''} di Telegram (chat pribadi).</li>
                <li>Kirim kode ini: <strong className="telegram-card__code">{code.code}</strong></li>
                <li>Kembali ke sini dan muat ulang status.</li>
              </ol>
              <p className="field__hint">Berlaku sampai {until}. Sekali pakai.</p>
              <div className="telegram-card__actions">
                <a className="btn btn--secondary" href={code.deep_link} target="_blank" rel="noopener noreferrer">Buka bot</a>
                <Button onClick={status.reload}>Periksa status</Button>
              </div>
            </>
          ) : (
            <>
              <p className="field__hint">{expired ? 'Kode kedaluwarsa. Buat kode baru lalu kirim ke bot.' : 'Tautkan Telegram agar bisa membuka form Booking dari bot dan menerima salinan notifikasi.'}</p>
              <div className="telegram-card__actions">
                <Button variant="primary" disabled={busy} onClick={() => void makeCode()}>{expired ? 'Buat kode baru' : 'Buat kode'}</Button>
              </div>
            </>
          )}
        </>
      )}

      {confirmUnlink && (
        <ConfirmDialog
          title="Putuskan Tautan Telegram?"
          confirmLabel="Putuskan tautan"
          tone="danger"
          busy={busy}
          error={error}
          onConfirm={() => void unlink()}
          onCancel={() => setConfirmUnlink(false)}
        >
          Notifikasi dan perintah /booking dari Telegram ini berhenti sampai Anda menautkan lagi.
        </ConfirmDialog>
      )}
    </div>
  )
}
