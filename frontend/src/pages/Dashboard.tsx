import { useEffect, useMemo, useRef, useState } from 'react'
import type { DashboardData, DriverCardData } from '../api/types'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { DashboardSkeleton } from '../components/DashboardSkeleton'
import { DriverCard } from '../components/DriverCard'
import { DriverDetailDialog } from '../components/DriverDetailDialog'
import { Icon } from '../components/Icon'
import { useAuth } from '../auth/AuthContext'
import { SummaryCard } from '../components/SummaryCard'
import { Timeline } from '../components/Timeline'
import { useToast } from '../components/Toast'
import { useDashboard } from '../hooks/useDashboard'
import { useResource } from '../hooks/useResource'
import { fetchAdminDrivers } from '../api/admin'
import { employeeRequest } from '../api/employee'
import { usePageTitle } from '../hooks/usePageTitle'
import { formatClock, formatLongDate, wibParts } from '../lib/date'

// Dashboard selalu hari ini (ARD bagian 15): tanpa pemilih tanggal dan tanpa riwayat terbaru.
export function Dashboard() {
  usePageTitle(null)
  const { state, retry } = useDashboard()
  const toast = useToast()
  const { state: auth } = useAuth()
  const admin = auth.status === 'admin' ? auth.admin : null
  const privateDrivers = useResource(`private-drivers:${auth.status}`, async (signal) => {
    if (auth.status === 'admin') return fetchAdminDrivers(signal)
    if (auth.status === 'employee' && !auth.employee.must_change_password) return employeeRequest<{ items: { id: number; phone: string }[] }>('/drivers', { signal })
    return { items: [] }
  })
  const phones = privateDrivers.state.status === 'ready' && (auth.status === 'admin' || (auth.status === 'employee' && !auth.employee.must_change_password)) ? privateDrivers.state.data.items : []
  const [opened, setOpened] = useState<{ driverId: number; trigger: HTMLElement | null } | null>(null)

  const data = state.status === 'ready' ? state.data : null
  const stale = state.status === 'ready' ? state.stale : null

  const wasStale = useRef(false)
  useEffect(() => {
    if (wasStale.current && state.status === 'ready' && !state.stale) toast('Data kembali diperbarui.')
    wasStale.current = state.status === 'ready' && state.stale !== null
  }, [state, toast])

  const openDriver = (driverId: number, trigger: HTMLElement | null) => setOpened({ driverId, trigger })
  const closeDriver = () => {
    opened?.trigger?.focus()
    setOpened(null)
  }
  const openedCard = data && opened ? data.drivers.find((c) => c.driver.id === opened.driverId) : undefined
  const today = data ? wibParts(data.generated_at).date : null

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__head">
        {admin && <h1 className="page__title">Hai,<br />Admin</h1>}
        <div className={admin ? 'page__when' : undefined}>
          {!admin && <h1 className="page__title">{today ? formatLongDate(today) : 'Dashboard'}</h1>}
          {admin && today && <p className="page__date">{formatLongDate(today)}</p>}
          {data && (
            <p className={`page__lead${stale ? ' page__lead--stale' : ''}`}>
              {stale ? (
                <>
                  <Icon name="overdue" size={14} /> Gagal memperbarui, data per {formatClock(data.generated_at)}
                </>
              ) : (
                `Terakhir diperbarui ${formatClock(data.generated_at)}`
              )}
            </p>
          )}
        </div>
      </div>

      {stale && data && (
        <Banner tone="warning" title="Gagal memperbarui data.">
          Data di bawah masih per {formatClock(data.generated_at)}. Percobaan berikutnya berjalan otomatis.
        </Banner>
      )}

      {state.status === 'loading' && <DashboardSkeleton />}

      {state.status === 'error' && (
        <section className="state-panel" role="alert">
          <h2 className="state-panel__title">
            {state.error.kind === 'rate_limited' ? 'Terlalu banyak permintaan' : 'Dashboard belum bisa dimuat'}
          </h2>
          <p className="state-panel__body">
            {state.error.kind === 'rate_limited'
              ? 'Coba lagi sebentar lagi.'
              : 'Data driver dan jadwal tidak berhasil diambil. Periksa koneksi, lalu coba lagi.'}
          </p>
          <Button variant="primary" onClick={retry}>Coba lagi</Button>
        </section>
      )}

      {data && today && <DashboardBody data={data} today={today} phones={phones} onOpen={openDriver} />}

      {data && today && opened && openedCard && (
        <DriverDetailDialog key={opened.driverId} card={openedCard} onClose={closeDriver} />
      )}
    </main>
  )
}

function DashboardBody({
  data,
  today,
  phones,
  onOpen,
}: {
  data: DashboardData
  today: string
  phones: { id: number; phone: string }[]
  onOpen: (driverId: number, trigger: HTMLElement) => void
}) {
  const drivers = useMemo(() => data.drivers.map((c) => c.driver), [data.drivers])
  const onLeaveIds = useMemo(
    () => new Set(data.drivers.filter((c) => c.state === 'cuti').map((c) => c.driver.id)),
    [data.drivers],
  )
  const openCard = (card: DriverCardData, trigger: HTMLElement) => onOpen(card.driver.id, trigger)

  return (
    <>
      <dl className="summary-grid">
        <SummaryCard label="Total Perjalanan Hari Ini" value={data.summary.total_trips} icon="trip" />
        <SummaryCard label="Sedang Jalan" value={data.summary.running ?? 0} icon="car" tone="running" />
        <SummaryCard label="Standby" value={data.summary.standby ?? 0} icon="user-check" tone="standby" />
        <SummaryCard label="Cuti" value={data.summary.on_leave ?? 0} icon="calendar-x" tone="cuti" />
      </dl>

      <section className="section" aria-labelledby="drivers-title">
        <div className="section__titles">
          <h2 id="drivers-title" className="section__title">Driver</h2>
          <p className="section__desc">{data.drivers.length} Driver Aktif</p>
        </div>
        {data.drivers.length === 0 ? (
          <p className="panel__empty panel__empty--standalone">Driver yang aktif akan tampil di sini setelah admin menambahkannya.</p>
        ) : (
          <ul className="driver-grid">
            {data.drivers.map((card) => (
              <DriverCard key={card.driver.id} card={card} today={today} phone={phones.find((item) => item.id === card.driver.id)?.phone} onOpen={openCard} />
            ))}
          </ul>
        )}
      </section>

      {data.drivers.length === 0 ? (
        <section className="panel" aria-labelledby="timeline-empty-title">
          <h2 id="timeline-empty-title" className="panel__title">Jadwal Hari Ini</h2>
          <p className="panel__empty">Jadwal muncul setelah ada driver dan booking.</p>
        </section>
      ) : (
        <Timeline drivers={drivers} items={data.timeline.items} onLeaveIds={onLeaveIds} date={today} nowIso={data.generated_at} onOpen={onOpen} />
      )}
    </>
  )
}
