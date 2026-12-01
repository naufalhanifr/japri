import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { fetchAdminBookings, fetchAdminDrivers, fetchDivisions, fetchTelegramMessages } from '../api/admin'
import type { AdminBooking, AdminDriver, TelegramMessage } from '../api/types'
import { BookingForm, NoActiveDriver } from '../components/BookingForm'
import { BookingStatusDialog } from '../components/BookingStatusDialog'
import { Button } from '../components/Button'
import { DatePicker } from '../components/DatePicker'
import { Icon } from '../components/Icon'
import { StatusBadge, type StatusKind } from '../components/StatusBadge'
import { useToast } from '../components/Toast'
import { usePageTitle } from '../hooks/usePageTitle'
import { useResource } from '../hooks/useResource'
import { bookingActions, bookingStatusNote, bookingTimeRange, messageFailure, messageSummary, messageTitle, type BookingAction } from '../lib/bookings'
import { formatClock, formatLongDate, formatWhen, todayWib } from '../lib/date'
import { selectionBounds, selectionFromSearch, selectionKey, selectionToSearch, type Selection } from '../lib/selection'

// shortcut: Log hanya menampilkan 20 pesan terbaru; tambah paginasi bila admin perlu melihat lebih jauh.
const LOG_SIZE = 20
const ACTION_LABELS: Record<BookingAction, string> = { edit: 'Ubah', cancel: 'Batalkan', complete: 'Tandai selesai' }

export function AdminBookings() {
  usePageTitle('Booking')
  const [search, setSearch] = useSearchParams()
  const today = useMemo(() => todayWib(), [])
  const selection = useMemo(() => selectionFromSearch(search, today), [search, today])
  const range = selectionBounds(selection, today)
  const schedule = useResource(`bookings:${selectionKey(selection)}`, async (signal) => ({
    page: await fetchAdminBookings(range, signal),
    now: Date.now(),
  }))
  const drivers = useResource('drivers', fetchAdminDrivers)
  const divisions = useResource('divisions', fetchDivisions)
  const toast = useToast()
  const [logVersion, setLogVersion] = useState(0)
  const [pending, setPending] = useState<{ action: BookingAction; booking: AdminBooking } | null>(null)
  const refresh = () => {
    schedule.reload()
    setLogVersion((n) => n + 1)
  }

  const change = (next: Selection) => {
    const params = selectionToSearch(next)
    const log = search.get('log')
    if (log) params.set('log', log)
    setSearch(params)
  }

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div>
        <h1 className="page__title">Booking</h1>
        <p className="page__lead">Buat booking untuk driver. Booking tersimpan lalu otomatis dikirim ke driver lewat Telegram.</p>
      </div>

      <div className="booking-layout">
        {drivers.state.status === 'ready' && divisions.state.status === 'ready' && (
          bookable(drivers.state.data.items).length === 0 ? (
            <NoActiveDriver />
          ) : (
            <BookingForm
              drivers={bookable(drivers.state.data.items)}
              divisions={divisions.state.data.items}
              today={today}
              onSaved={() => {
                toast('Booking disimpan')
                refresh()
              }}
            />
          )
        )}
        <div className="booking-layout__main">
          <section className="panel" aria-labelledby="schedule-title">
            <div className="panel__head">
              <div>
                <h2 id="schedule-title" className="panel__title">
                  {selection.kind === 'today' ? 'Jadwal hari ini' : 'Jadwal tanggal ini'}
                </h2>
                {schedule.state.status === 'ready' && (
                  <p className="panel__meta">
                    {selection.kind !== 'today' && `${formatLongDate(range.start)}${range.start !== range.end ? ` sampai ${formatLongDate(range.end)}` : ''} · `}
                    {schedule.state.data.page.total} booking · urut jam mulai
                  </p>
                )}
              </div>
              <DatePicker selection={selection} today={today} onChange={change} />
            </div>

            {schedule.state.status === 'loading' && <p className="panel__empty" aria-busy="true">Memuat jadwal...</p>}
            {schedule.state.status === 'error' && (
              <div className="state-panel state-panel--center state-panel--flat" role="alert">
                <h3 className="state-panel__title">Jadwal belum bisa dimuat</h3>
                <p className="state-panel__body">Periksa koneksi, lalu coba lagi.</p>
                <Button variant="primary" onClick={schedule.reload}>Coba lagi</Button>
              </div>
            )}
            {schedule.state.status === 'ready' && schedule.state.data.page.items.length === 0 && (
              <div className="state-panel state-panel--center state-panel--flat">
                <h3 className="state-panel__title">Belum ada jadwal pada tanggal ini</h3>
                <p className="state-panel__body">Booking yang dibuat untuk tanggal ini akan muncul di sini.</p>
              </div>
            )}
            {schedule.state.status === 'ready' && schedule.state.data.page.items.length > 0 && (
              <ScheduleTable
                bookings={schedule.state.data.page.items}
                now={schedule.state.data.now}
                today={today}
                onAction={(action, booking) => setPending({ action, booking })}
              />
            )}
          </section>

          <TelegramLog version={logVersion} />
        </div>
      </div>

      {pending?.action === 'edit' && drivers.state.status === 'ready' && divisions.state.status === 'ready' && (
        <BookingForm
          key={pending.booking.id}
          booking={pending.booking}
          drivers={bookable(drivers.state.data.items)}
          divisions={divisions.state.data.items}
          today={today}
          onSaved={() => {
            setPending(null)
            toast('Perubahan tersimpan')
            refresh()
          }}
          onCancel={() => setPending(null)}
          onConflict={refresh}
        />
      )}

      {(pending?.action === 'cancel' || pending?.action === 'complete') && (
        <BookingStatusDialog
          key={`${pending.action}-${pending.booking.id}`}
          action={pending.action}
          booking={pending.booking}
          onDone={() => {
            setPending(null)
            refresh()
          }}
          onConflict={refresh}
          onClose={() => setPending(null)}
        />
      )}
    </main>
  )
}

// Hanya driver Aktif dan tidak Cuti yang ditawarkan (FR-8); server tetap menolak yang lain.
const bookable = (drivers: AdminDriver[]) => drivers.filter((d) => d.is_active && !d.is_on_leave)

function statusKinds(booking: AdminBooking): StatusKind[] {
  if (booking.status === 'berjalan' && booking.overdue) return ['berjalan', 'overdue']
  return [booking.status]
}

function ScheduleTable({
  bookings,
  now,
  today,
  onAction,
}: {
  bookings: AdminBooking[]
  now: number
  today: string
  onAction: (action: BookingAction, booking: AdminBooking) => void
}) {
  return (
    <div className="booking-table-wrap">
    <table className="booking-table">
      <thead>
        <tr>
          <th scope="col">Jam</th>
          <th scope="col">Driver</th>
          <th scope="col">Pemesan</th>
          <th scope="col">Tujuan</th>
          <th scope="col">Status</th>
          <th scope="col">Aksi</th>
        </tr>
      </thead>
      <tbody>
        {bookings.map((booking) => {
          const note = bookingStatusNote(booking, now, today)
          const actions = bookingActions(booking)
          const overdue = booking.status === 'berjalan' && booking.overdue
          return (
            <tr key={booking.id} className={overdue ? 'is-overdue' : undefined}>
              <td data-label="Jam" className="booking-table__time">{bookingTimeRange(booking)}</td>
              <td data-label="Driver">{booking.driver.name}</td>
              <td data-label="Pemesan">
                {booking.requester_name}
                <span className="booking-table__sub"><span className="booking-table__division-word">Divisi </span>{booking.division}</span>
              </td>
              <td data-label="Tujuan">
                {booking.destination}
                {overdue && (
                  <span className="booking-table__warn">
                    Sudah lewat jam selesai {formatClock(booking.end_at)}. Belum ditandai selesai.
                  </span>
                )}
              </td>
              <td data-label="Status">
                <span className="booking-table__badges">
                  {statusKinds(booking).map((kind) => <StatusBadge key={kind} kind={kind} />)}
                </span>
                {note && <span className="booking-table__sub">{note}</span>}
              </td>
              <td data-label="Aksi">
                {actions.length === 0 ? (
                  <span className="booking-table__sub">Tidak ada aksi</span>
                ) : (
                  <span className="booking-table__actions">
                    {actions.map((action) => (
                      <Button
                        key={action}
                        className={`btn--small${action === 'cancel' ? ' btn--danger-line' : ''}`}
                        aria-label={`${ACTION_LABELS[action]} booking ${booking.driver.name} ${bookingTimeRange(booking)}`}
                        onClick={() => onAction(action, booking)}
                      >
                        {ACTION_LABELS[action]}
                      </Button>
                    ))}
                  </span>
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
    </div>
  )
}

const MESSAGE_BADGE: Record<TelegramMessage['status'], StatusKind> = {
  sent: 'pesan_terkirim',
  failed: 'pesan_gagal',
  pending: 'pesan_menunggu',
  skipped: 'pesan_tidak_dikirim',
}

function TelegramLog({ version }: { version: number }) {
  const [search, setSearch] = useSearchParams()
  const all = useResource(`log:all:${version}`, (signal) => fetchTelegramMessages(false, LOG_SIZE, signal))
  const failedCount = all.state.status === 'ready' ? all.state.data.failed_count : 0
  const onlyFailed = search.get('log') === 'gagal' && failedCount > 0
  const failed = useResource(onlyFailed ? `log:failed:${version}` : 'log:off', (signal) =>
    onlyFailed ? fetchTelegramMessages(true, LOG_SIZE, signal) : Promise.resolve(null),
  )
  const shown = onlyFailed ? failed : all
  const setFilter = (next: boolean) =>
    setSearch(
      (current) => {
        const params = new URLSearchParams(current)
        if (next) params.set('log', 'gagal')
        else params.delete('log')
        return params
      },
      { replace: true },
    )
  const retry = () => {
    all.reload()
    if (onlyFailed) failed.reload()
  }

  return (
    <section className="panel" aria-labelledby="log-title">
      <div>
        <h2 id="log-title" className="panel__title">Pesan Telegram terakhir</h2>
        <p className="panel__meta">Terbaru di atas · maksimal {LOG_SIZE} baris</p>
      </div>

      {all.state.status === 'ready' && all.state.data.total > 0 && (
        <fieldset className="choice-cards">
          <legend className="visually-hidden">Tampilkan pesan</legend>
          <label className={onlyFailed ? '' : 'is-selected'}>
            <input type="radio" name="log-filter" checked={!onlyFailed} onChange={() => setFilter(false)} />
            Semua ({all.state.data.total})
          </label>
          <label className={onlyFailed ? 'is-selected' : ''}>
            <input type="radio" name="log-filter" checked={onlyFailed} disabled={failedCount === 0} onChange={() => setFilter(true)} />
            Gagal ({failedCount})
          </label>
        </fieldset>
      )}

      {shown.state.status === 'loading' && <p className="panel__empty" aria-busy="true">Memuat log...</p>}
      {shown.state.status === 'error' && (
        <div className="state-panel state-panel--center state-panel--flat" role="alert">
          <h3 className="state-panel__title">Log belum bisa dimuat</h3>
          <p className="state-panel__body">Periksa koneksi, lalu coba lagi.</p>
          <Button variant="primary" onClick={retry}>Coba lagi</Button>
        </div>
      )}
      {shown.state.status === 'ready' && shown.state.data && shown.state.data.items.length === 0 && (
        <div className="state-panel state-panel--center state-panel--flat">
          <h3 className="state-panel__title">Belum ada pesan terkirim</h3>
          <p className="state-panel__body">Pesan ke driver muncul di sini setelah booking disimpan.</p>
        </div>
      )}
      {shown.state.status === 'ready' && shown.state.data && shown.state.data.items.length > 0 && (
        <ul className="log-list">
          {shown.state.data.items.map((message) => {
            const failure = messageFailure(message)
            return (
              <li key={message.id} className="log-item">
                <div className="log-item__text">
                  <p className="log-item__title">{messageTitle(message)}</p>
                  <p className="booking-table__sub">{messageSummary(message)}</p>
                  {failure && <p className="booking-table__warn">{failure.text}</p>}
                  {failure?.fixInDrivers && (
                    <Link className="text-link log-item__link" to="/admin/driver">
                      Buka Kelola driver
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
      )}
    </section>
  )
}
