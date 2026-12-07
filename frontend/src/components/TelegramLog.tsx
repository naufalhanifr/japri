import { useState } from 'react'
import { Link } from 'react-router-dom'
import { fetchTelegramMessages } from '../api/admin'
import { PAGE_SIZE } from '../config'
import type { TelegramMessage } from '../api/types'
import { useResource } from '../hooks/useResource'
import { messageFailure, messageSummary, messageTitle } from '../lib/bookings'
import { formatClock, formatWhen, todayWib } from '../lib/date'
import { Button } from './Button'
import { ConfirmDialog } from './ConfirmDialog'
import { Icon } from './Icon'
import { Pagination } from './Pagination'
import { StatusBadge, type StatusKind } from './StatusBadge'

const MESSAGE_BADGE: Record<TelegramMessage['status'], StatusKind> = {
  sent: 'pesan_terkirim',
  failed: 'pesan_gagal',
  pending: 'pesan_menunggu',
  skipped: 'pesan_tidak_dikirim',
}

const MESSAGE_STATUS_TEXT: Record<TelegramMessage['status'], string> = {
  sent: 'Terkirim',
  failed: 'Gagal',
  pending: 'Menunggu',
  skipped: 'Tidak dikirim',
}

// Tab Pesan Telegram di Riwayat: terbaru di atas, 10 pesan per halaman (ARD bagian 16, D6). Tanpa filter (PRD 18 T12).
export function TelegramLog({ page, onPage }: { page: number; onPage: (page: number) => void }) {
  const [detail, setDetail] = useState<TelegramMessage | null>(null)
  const result = useResource(`telegram:${page}`, (signal) => fetchTelegramMessages({ onlyFailed: false, page, pageSize: PAGE_SIZE }, signal))

  return (
    <section className="panel" aria-labelledby="log-title">
      <div className="panel__titles">
        <h2 id="log-title" className="panel__title">Pesan Telegram</h2>
        <p className="panel__meta">Terbaru di atas · {PAGE_SIZE} pesan per halaman</p>
      </div>

      {result.state.status === 'loading' && <p className="panel__empty" aria-busy="true">Memuat pesan...</p>}
      {result.state.status === 'error' && (
        <div className="state-panel state-panel--center state-panel--flat" role="alert">
          <h3 className="state-panel__title">Pesan Belum Bisa Dimuat</h3>
          <p className="state-panel__body">Periksa koneksi, lalu coba lagi.</p>
          <Button variant="primary" onClick={result.reload}>Coba Lagi</Button>
        </div>
      )}
      {result.state.status === 'ready' && result.state.data.items.length === 0 && (
        <div className="state-panel state-panel--center state-panel--flat">
          <h3 className="state-panel__title">Belum Ada Pesan Terkirim</h3>
          <p className="state-panel__body">Pesan ke driver muncul di sini setelah pesanan disimpan.</p>
        </div>
      )}
      {result.state.status === 'ready' && result.state.data.items.length > 0 && (
        <>
          <ul className="log-list">
            {result.state.data.items.map((message) => {
              const failure = messageFailure(message)
              return (
                <li key={message.id} className="log-item">
                  <div className="log-item__text">
                    <p className="log-item__title">{messageTitle(message)}</p>
                    <p className="booking-table__sub">{messageSummary(message)}</p>
                    {failure && <p className="booking-table__warn">{failure.text}</p>}
                    {failure?.fixInDrivers && (
                      <Link className="text-link log-item__link" to="/admin/driver">
                        Buka Kelola Driver
                        <Icon name="next" size={14} />
                      </Link>
                    )}
                  </div>
                  <div className="log-item__meta">
                    <StatusBadge kind={MESSAGE_BADGE[message.status]} />
                    <span className="booking-table__sub">{formatWhen(message.sent_at ?? message.created_at, todayWib())}</span>
                    <Button onClick={() => setDetail(message)}>Detail</Button>
                  </div>
                </li>
              )
            })}
          </ul>
          <Pagination
            page={result.state.data.page}
            pageSize={result.state.data.page_size}
            total={result.state.data.total}
            itemsOnPage={result.state.data.items.length}
            noun="pesan"
            label="Halaman pesan Telegram"
            onPage={onPage}
          />
        </>
      )}

      {detail && (
        <ConfirmDialog title="Detail Pesan" cancelLabel="Tutup" busy={false} error={null} onCancel={() => setDetail(null)}>
          <p><span className="fact__label">Dari:</span> {messageTitle(detail)}</p>
          <p><span className="fact__label">Isi:</span> {messageSummary(detail)}</p>
          <p>
            <span className="fact__label">Status:</span> {MESSAGE_STATUS_TEXT[detail.status]}
            {detail.sent_at && ` pukul ${formatClock(detail.sent_at)}`}
          </p>
          {messageFailure(detail) && <p className="booking-table__warn">{messageFailure(detail)!.text}</p>}
        </ConfirmDialog>
      )}
    </section>
  )
}
