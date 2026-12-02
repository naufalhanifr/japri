import { Link } from 'react-router-dom'
import { fetchTelegramMessages } from '../api/admin'
import { PAGE_SIZE } from '../config'
import { useResource } from '../hooks/useResource'
import { messageFailure, messageSummary, messageTitle } from '../lib/bookings'
import { formatWhen, todayWib } from '../lib/date'
import type { TelegramMessage } from '../api/types'
import { Button } from './Button'
import { Icon } from './Icon'
import { Pagination } from './Pagination'
import { StatusBadge, type StatusKind } from './StatusBadge'

const MESSAGE_BADGE: Record<TelegramMessage['status'], StatusKind> = {
  sent: 'pesan_terkirim',
  failed: 'pesan_gagal',
  pending: 'pesan_menunggu',
  skipped: 'pesan_tidak_dikirim',
}

// Tab Pesan Telegram di Riwayat: terbaru di atas, 10 pesan per halaman (ARD bagian 16, D6).
export function TelegramLog({
  onlyFailed,
  page,
  onFilter,
  onPage,
}: {
  onlyFailed: boolean
  page: number
  onFilter: (onlyFailed: boolean) => void
  onPage: (page: number) => void
}) {
  const result = useResource(`telegram:${onlyFailed}:${page}`, (signal) =>
    fetchTelegramMessages({ onlyFailed, page, pageSize: PAGE_SIZE }, signal),
  )
  // Jumlah Semua dan Gagal ikut tampil di pilihan; dua-duanya dibaca dari respons yang sama bila memungkinkan.
  const all = useResource('telegram:counts', (signal) => fetchTelegramMessages({ onlyFailed: false, page: 1, pageSize: 1 }, signal))
  const counts = all.state.status === 'ready' ? all.state.data : null

  return (
    <section className="panel" aria-labelledby="log-title">
      <div className="panel__titles">
        <h2 id="log-title" className="panel__title">Pesan Telegram</h2>
        <p className="panel__meta">Terbaru di atas · {PAGE_SIZE} pesan per halaman</p>
      </div>

      {counts && counts.total > 0 && (
        <fieldset className="choice-cards">
          <legend className="visually-hidden">Tampilkan pesan</legend>
          <label className={onlyFailed ? '' : 'is-selected'}>
            <input type="radio" name="log-filter" checked={!onlyFailed} onChange={() => onFilter(false)} />
            Semua ({counts.total})
          </label>
          <label className={onlyFailed ? 'is-selected' : ''}>
            <input type="radio" name="log-filter" checked={onlyFailed} disabled={counts.failed_count === 0 && !onlyFailed} onChange={() => onFilter(true)} />
            Gagal ({counts.failed_count})
          </label>
        </fieldset>
      )}

      {result.state.status === 'loading' && <p className="panel__empty" aria-busy="true">Memuat pesan...</p>}
      {result.state.status === 'error' && (
        <div className="state-panel state-panel--center state-panel--flat" role="alert">
          <h3 className="state-panel__title">Pesan Belum Bisa Dimuat</h3>
          <p className="state-panel__body">Periksa koneksi, lalu coba lagi.</p>
          <Button variant="primary" onClick={result.reload}>Coba lagi</Button>
        </div>
      )}
      {result.state.status === 'ready' && result.state.data.items.length === 0 && (
        <div className="state-panel state-panel--center state-panel--flat">
          <h3 className="state-panel__title">{onlyFailed ? 'Tidak Ada Pesan Gagal' : 'Belum Ada Pesan Terkirim'}</h3>
          <p className="state-panel__body">Pesan ke driver muncul di sini setelah booking disimpan.</p>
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
    </section>
  )
}
