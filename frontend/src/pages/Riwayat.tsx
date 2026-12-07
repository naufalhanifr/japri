import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { deleteHistory, fetchAdminBookings, fetchAdminDrivers, fetchDivisions } from '../api/admin'
import { useAuth } from '../auth/AuthContext'
import { AdminBookingTable } from '../components/AdminBookingTable'
import { BookingActionDialogs, bookable, type PendingAction } from '../components/BookingActionDialogs'
import { BookingDetailDialog } from '../components/BookingDetailDialog'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { HistoryExportDialog } from '../components/HistoryExportDialog'
import { HistoryFilters } from '../components/HistoryFilters'
import { HistoryFormDialog } from '../components/HistoryFormDialog'
import { Pagination } from '../components/Pagination'
import { TelegramLog } from '../components/TelegramLog'
import type { AdminBooking, AdminBookingsPage } from '../api/types'
import { PAGE_SIZE } from '../config'
import { usePageTitle } from '../hooks/usePageTitle'
import { useCategoryNames } from '../hooks/useCategoryNames'
import { useResource } from '../hooks/useResource'
import { useToast } from '../components/Toast'
import { historyActions, isHistoryBooking, type HistoryAction } from '../lib/bookings'
import { todayWib } from '../lib/date'
import {
  defaultWindow,
  hasFilters,
  historyToSearch,
  parseHistorySearch,
  type HistoryFilters as Filters,
  type HistoryTab,
} from '../lib/historyQuery'

const TABS: { id: HistoryTab; label: string }[] = [
  { id: 'booking', label: 'Booking' },
  { id: 'telegram', label: 'Pesan Telegram' },
]

export function Riwayat() {
  usePageTitle('Riwayat')
  const [search, setSearch] = useSearchParams()
  const today = useMemo(() => todayWib(), [])
  const params = useMemo(() => parseHistorySearch(search), [search])
  const filters: Filters = { driverId: params.driverId, from: params.from, to: params.to, status: params.status }
  const range = params.from && params.to ? { from: params.from, to: params.to } : defaultWindow(today)
  const tabRefs = useRef<Record<HistoryTab, HTMLButtonElement | null>>({ booking: null, telegram: null })

  const drivers = useResource('drivers', fetchAdminDrivers)
  const divisions = useResource('divisions', fetchDivisions)
  const [pending, setPending] = useState<PendingAction | null>(null)
  // Aksi admin di Riwayat (R3, R9): hanya admin yang melihatnya.
  const { state: auth } = useAuth()
  const isAdmin = auth.status === 'admin'
  const toast = useToast()
  const [exporting, setExporting] = useState(false)
  const [historyForm, setHistoryForm] = useState<AdminBooking | 'new' | null>(null)
  const [deleting, setDeleting] = useState<AdminBooking | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [detail, setDetail] = useState<AdminBooking | null>(null)

  const blocked = params.rangeProblem !== null
  const schedule = useResource(
    `riwayat:${blocked ? 'blocked' : [range.from, range.to, params.driverId, params.status, params.page].join('|')}`,
    async (signal) => {
      if (blocked || params.tab !== 'booking') return null
      return {
        result: await fetchAdminBookings(
          { ...range, driverId: params.driverId, status: params.status, page: params.page, pageSize: PAGE_SIZE, order: 'desc' },
          signal,
        ),
        now: Date.now(),
      }
    },
  )

  const go = (next: Filters, page = 1) => setSearch(historyToSearch(next, page))
  const reset = () => go({ driverId: null, from: null, to: null, status: null })
  const selectTab = (tab: HistoryTab) => {
    if (tab === 'booking') setSearch(historyToSearch(filters))
    else setSearch(new URLSearchParams({ tab }))
    tabRefs.current[tab]?.focus()
  }
  const onTabKey = (event: KeyboardEvent, index: number) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    if (!step) return
    event.preventDefault()
    selectTab(TABS[(index + step + TABS.length) % TABS.length].id)
  }

  const driverList = drivers.state.status === 'ready' ? drivers.state.data.items : null
  const divisionList = divisions.state.status === 'ready' ? divisions.state.data.items : null
  const filtered = hasFilters(filters)
  const categoryNames = useCategoryNames(divisionList)

  const onAction = (action: HistoryAction, booking: AdminBooking) => {
    if (action === 'delete') {
      setDeleteError(null)
      setDeleting(booking)
    } else if (action === 'edit' && isHistoryBooking(booking)) {
      setHistoryForm(booking)
    } else {
      setPending({ action, booking })
    }
  }

  const confirmDelete = async (booking: AdminBooking) => {
    setDeleteBusy(true)
    setDeleteError(null)
    try {
      await deleteHistory(booking.id)
      setDeleting(null)
      toast('Riwayat dihapus')
      schedule.reload()
    } catch {
      setDeleteError('Riwayat belum dihapus. Coba lagi.')
    } finally {
      setDeleteBusy(false)
    }
  }

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div>
        <h1 className="page__title">Riwayat</h1>
        <p className="page__lead">Booking dan pesan Telegram ke driver, terbaru di atas.</p>
      </div>

      <div className="tabs" role="tablist" aria-label="Isi riwayat">
        {TABS.map((tab, index) => (
          <button
            key={tab.id}
            ref={(node) => { tabRefs.current[tab.id] = node }}
            id={`tab-${tab.id}`}
            type="button"
            role="tab"
            className="tabs__tab"
            aria-selected={params.tab === tab.id}
            aria-controls={`panel-${tab.id}`}
            tabIndex={params.tab === tab.id ? 0 : -1}
            onClick={() => selectTab(tab.id)}
            onKeyDown={(event) => onTabKey(event, index)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {params.tab === 'telegram' ? (
        <div id="panel-telegram" role="tabpanel" aria-labelledby="tab-telegram" className="tabs__panel">
          <TelegramLog
            onlyFailed={params.failedOnly}
            page={params.page}
            onFilter={(onlyFailed) => setSearch(new URLSearchParams({ tab: 'telegram', ...(onlyFailed ? { failed: '1' } : {}) }))}
            onPage={(page) =>
              setSearch(new URLSearchParams({ tab: 'telegram', ...(params.failedOnly ? { failed: '1' } : {}), ...(page > 1 ? { page: String(page) } : {}) }))
            }
          />
        </div>
      ) : (
        <div id="panel-booking" role="tabpanel" aria-labelledby="tab-booking" className="tabs__panel">
          {isAdmin && (
            <div className="page__actions">
              <Button onClick={() => setExporting(true)}>Ekspor Excel</Button>
              <Button variant="primary" onClick={() => setHistoryForm('new')}>Tambah perjalanan</Button>
            </div>
          )}

          <HistoryFilters
            filters={filters}
            range={range}
            drivers={drivers.state}
            today={today}
            rangeProblem={params.rangeProblem}
            onChange={(next) => go(next)}
            onReset={reset}
            onRetryDrivers={drivers.reload}
          />

          <section className="panel" aria-labelledby="results-title" aria-busy={schedule.state.status === 'loading'}>
            <div className="panel__titles">
              <h2 id="results-title" className="panel__title">Riwayat Booking</h2>
              {schedule.state.status === 'ready' && schedule.state.data && schedule.state.data.result.total > 0 && (
                <p className="panel__meta">{schedule.state.data.result.total} booking · terbaru di atas</p>
              )}
            </div>

            {blocked && <p className="panel__empty">Perbaiki tanggal di filter untuk melihat hasilnya.</p>}
            {!blocked && schedule.state.status === 'loading' && <p className="panel__empty" aria-busy="true">Memuat riwayat...</p>}
            {!blocked && schedule.state.status === 'error' && (
              <div className="state-panel state-panel--center state-panel--flat" role="alert">
                <h3 className="state-panel__title">Riwayat Belum Bisa Dimuat</h3>
                <p className="state-panel__body">Filter Anda tetap tersimpan. Periksa koneksi, lalu coba lagi.</p>
                <Button variant="primary" onClick={schedule.reload}>Coba lagi</Button>
              </div>
            )}
            {!blocked && schedule.state.status === 'ready' && schedule.state.data && (
              <ResultBody
                data={schedule.state.data}
                filtered={filtered}
                categories={categoryNames}
                onReset={reset}
                onPage={(page) => go(filters, page)}
                actionsFor={isAdmin ? historyActions : noActions}
                onAction={onAction}
                onDetail={isAdmin ? setDetail : undefined}
              />
            )}
          </section>

          {isAdmin && driverList && historyForm !== null && (
            <HistoryFormDialog
              booking={historyForm === 'new' ? null : historyForm}
              drivers={driverList.filter((d) => d.is_active)}
              today={today}
              onSaved={() => { setHistoryForm(null); toast('Riwayat disimpan'); schedule.reload() }}
              onCancel={() => setHistoryForm(null)}
            />
          )}
          {isAdmin && driverList && exporting && (
            <HistoryExportDialog today={today} drivers={driverList} onDone={() => setExporting(false)} onCancel={() => setExporting(false)} />
          )}
          {isAdmin && detail && (
            <BookingDetailDialog booking={detail} chatHref={`/api/admin/drivers/${detail.driver.id}/chat`} onClose={() => setDetail(null)} />
          )}
          {isAdmin && deleting && (
            <ConfirmDialog
              title={`Hapus riwayat ${deleting.driver.name}?`}
              confirmLabel="Hapus"
              busyLabel="Menghapus..."
              cancelLabel="Batal"
              tone="danger"
              busy={deleteBusy}
              error={deleteError}
              onConfirm={() => void confirmDelete(deleting)}
              onCancel={() => setDeleting(null)}
            >
              <p>Riwayat ini tidak tampil lagi di daftar dan ekspor. Tidak ada pesan Telegram yang dikirim.</p>
            </ConfirmDialog>
          )}

          {driverList && divisionList && (
            <BookingActionDialogs
              pending={pending}
              drivers={bookable(driverList)}
              divisions={divisionList}
              today={today}
              onClose={() => setPending(null)}
              onChanged={schedule.reload}
            />
          )}
        </div>
      )}
    </main>
  )
}

const noActions = (): HistoryAction[] => []

function ResultBody({
  data,
  filtered,
  categories,
  onReset,
  onPage,
  actionsFor,
  onAction,
  onDetail,
}: {
  data: { result: AdminBookingsPage; now: number }
  filtered: boolean
  categories: Map<number, string>
  onReset: () => void
  onPage: (page: number) => void
  actionsFor: (booking: AdminBooking) => HistoryAction[]
  onAction: (action: HistoryAction, booking: AdminBooking) => void
  onDetail?: (booking: AdminBooking) => void
}) {
  const { result } = data
  if (result.total === 0) {
    return (
      <div className="state-panel state-panel--center state-panel--flat">
        <h3 className="state-panel__title">{filtered ? 'Tidak Ada Riwayat untuk Filter Ini' : 'Belum Ada Riwayat'}</h3>
        <p className="state-panel__body">
          {filtered ? 'Coba ubah tanggal atau status, atau hapus semua filter.' : 'Booking yang sudah dibuat akan muncul di sini.'}
        </p>
        {filtered && <Button variant="primary" onClick={onReset}>Hapus filter</Button>}
      </div>
    )
  }
  if (result.items.length === 0) {
    return (
      <div className="state-panel state-panel--center state-panel--flat">
        <h3 className="state-panel__title">Halaman Ini Kosong</h3>
        <p className="state-panel__body">Hasil hanya sampai halaman {Math.ceil(result.total / result.page_size)}.</p>
        <Button variant="primary" onClick={() => onPage(1)}>Ke halaman pertama</Button>
      </div>
    )
  }
  return (
    <>
      <AdminBookingTable bookings={result.items} categories={categories} history actionsFor={actionsFor} onAction={onAction} onDetail={onDetail} />
      <Pagination
        page={result.page}
        pageSize={result.page_size}
        total={result.total}
        itemsOnPage={result.items.length}
        noun="booking"
        label="Halaman riwayat booking"
        onPage={onPage}
      />
    </>
  )
}
