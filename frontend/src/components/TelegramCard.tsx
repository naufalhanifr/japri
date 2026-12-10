import { useState } from 'react'
import { ApiError } from '../api/client'
import { createTelegramLinkCode, fetchAdminTelegram, unlinkAdminTelegram, updateAdminTelegramNotify } from '../api/account'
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
  const [code, setCode] = useState<Code | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmUnlink, setConfirmUnlink] = useState(false)
  const [now] = useState(() => Date.now())
  const [notify, setNotify] = useState<boolean | null>(null)
  const [saving, setSaving] = useState<boolean | null>(null)
  const [notifyFailed, setNotifyFailed] = useState<boolean | null>(null)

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
      setNotify(null)
      status.reload()
      toast('Tautan Telegram Diputuskan')
    }
  }

  const saveNotify = async (next: boolean) => {
    setSaving(next)
    setNotifyFailed(null)
    try {
      setNotify((await updateAdminTelegramNotify(next)).notify_employee_bookings)
    } catch {
      setNotifyFailed(next)
    } finally {
      setSaving(null)
    }
  }

  if (status.state.status === 'loading') return <p className="field__hint" aria-busy="true">Memuat status Telegram...</p>
  if (status.state.status === 'error') {
    return <Banner tone="danger" title="Status Telegram Belum Bisa Dimuat" action={<Button onClick={status.reload}>Coba Lagi</Button>}>Coba lagi sebentar lagi.</Banner>
  }
  const telegram = status.state.data
  const expired = code !== null && new Date(code.expires_at).getTime() <= now
  const until = code ? `${formatLongDate(wibParts(code.expires_at).date)} pukul ${formatClock(code.expires_at)}` : ''

  return (
    <div className="telegram-card">
      {error && <Banner tone="danger" title="Belum Berhasil">{error}</Banner>}
      {notifyFailed !== null && (
        <Banner tone="danger" title="Belum Berhasil" action={<Button onClick={() => void saveNotify(notifyFailed)}>Coba Lagi</Button>}>
          Pengaturan notifikasi belum bisa disimpan. Coba lagi.
        </Banner>
      )}
      <div className="telegram-card__row">
        <p>Status</p>
        <StatusBadge kind={telegram.linked ? 'terhubung' : 'belum_terhubung'} />
      </div>

      {telegram.linked ? (
        <>
          <p className="field__hint">Kirim /booking ke bot di chat pribadi untuk membuka form pesanan lewat tautan sekali pakai.</p>
          <div className="telegram-card__row">
            <div>
              <p id="telegram-notify-label" className="field__label">Terima Notifikasi Pesanan</p>
              <p className="field__hint" aria-live="polite">{saving !== null ? 'Menyimpan...' : 'Saat mati, Anda tidak menerima notifikasi pesanan pegawai dan aksi driver. Perintah bot tetap bisa dipakai.'}</p>
            </div>
            <Switch checked={saving ?? notify ?? telegram.notify_employee_bookings} disabled={saving !== null} labelId="telegram-notify-label" onChange={(next) => void saveNotify(next)} />
          </div>
          <div className="telegram-card__actions">
            <Button className="btn--danger-line" disabled={busy} onClick={() => setConfirmUnlink(true)}>Putuskan Tautan</Button>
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
                <a className="btn btn--secondary" href={code.deep_link} target="_blank" rel="noopener noreferrer">Buka Bot</a>
                <Button onClick={status.reload}>Periksa Status</Button>
              </div>
            </>
          ) : (
            <>
              <p className="field__hint">{expired ? 'Kode kedaluwarsa. Buat kode baru lalu kirim ke bot.' : 'Tautkan Telegram agar bisa membuka form pesanan dari bot dan menerima salinan notifikasi.'}</p>
              <div className="telegram-card__actions">
                <Button variant="primary" disabled={busy} onClick={() => void makeCode()}>{expired ? 'Buat Kode Baru' : 'Buat Kode'}</Button>
              </div>
            </>
          )}
        </>
      )}

      {confirmUnlink && (
        <ConfirmDialog
          title="Putuskan Tautan Telegram?"
          confirmLabel="Putuskan Tautan"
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
