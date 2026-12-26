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
import { usePageTitle } from '../hooks/usePageTitle'
import { isUnlinked } from '../lib/drivers'
import { formatClock, formatLongDate, wibParts } from '../lib/date'

// Dashboard selalu hari ini (ARD bagian 15): tanpa pemilih tanggal dan tanpa riwayat terbaru.
export function Dashboard() {
  usePageTitle(null)
  const { state, retry } = useDashboard()
  const toast = useToast()
  const { state: auth } = useAuth()
  // Chat Driver membuka pengalihan server di tab baru; hanya untuk admin atau pegawai yang sudah mengganti sandi.
  const chatBase = auth.status === 'admin' ? '/api/admin/drivers' : auth.status === 'employee' && !auth.employee.must_change_password ? '/api/employee/drivers' : null
  // Teks Standby menurut peran (dok 09, JAPRI-185); driver tidak memesan, jadi kartunya tanpa kalimat.
  const booker = auth.status === 'admin' || auth.status === 'employee'
  // Nama kontak Grab Bisnis datang dari server (05 §6.2 {kontak}); belum diatur berarti teks tanpa nama.
  const contactName = state.status === 'ready' ? state.data.grab_contact?.display_name : undefined
  const visitorHint = contactName ? `Hubungi ${contactName} lewat telegram atau Login untuk memesan.` : 'Login untuk memesan.'
  const standbyCard = booker ? 'Bisa dipesan lewat menu Pesan Driver.' : auth.status === 'driver' ? undefined : visitorHint
  const standbyDetail = booker
    ? 'Driver bisa dipesan lewat menu Pesan Driver.'
    : auth.status === 'driver' ? 'Driver bisa dipesan.' : `Driver bisa dipesan. ${visitorHint}`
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
        <div>
          <h1 className="page__title">{today ? formatLongDate(today) : 'Dashboard'}</h1>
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
            {state.error.kind === 'rate_limited' ? 'Terlalu Banyak Permintaan' : 'Dashboard Belum Bisa Dimuat'}
          </h2>
          <p className="state-panel__body">
            {state.error.kind === 'rate_limited'
              ? 'Coba lagi sebentar lagi.'
              : 'Data driver dan jadwal tidak berhasil diambil. Periksa koneksi, lalu coba lagi.'}
          </p>
          <Button variant="primary" onClick={retry}>Coba Lagi</Button>
        </section>
      )}

      {data && today && <DashboardBody data={data} today={today} standbyText={standbyCard} onOpen={openDriver} />}

      {data && today && opened && openedCard && (
        <DriverDetailDialog key={opened.driverId} card={openedCard} standbyText={standbyDetail} chatHref={chatBase ? `${chatBase}/${openedCard.driver.id}/chat` : undefined} onClose={closeDriver} />
      )}
    </main>
  )
}

function DashboardBody({
  data,
  today,
  standbyText,
  onOpen,
}: {
  data: DashboardData
  today: string
  standbyText?: string
  onOpen: (driverId: number, trigger: HTMLElement) => void
}) {
  const drivers = useMemo(() => data.drivers.map((c) => c.driver), [data.drivers])
  const onLeaveIds = useMemo(
    () => new Set(data.drivers.filter((c) => c.state === 'cuti').map((c) => c.driver.id)),
    [data.drivers],
  )
  // Standby = kartu berlencana Standby; driver Nonaktif (belum tertaut Telegram) tidak dihitung (JAPRI-207).
  const standbyCount = data.summary.standby == null ? 0 : data.drivers.filter((c) => c.state === 'standby' && !isUnlinked(c)).length
  const openCard = (card: DriverCardData, trigger: HTMLElement) => onOpen(card.driver.id, trigger)

  return (
    <>
      <dl className="summary-grid">
        <SummaryCard label="Total Perjalanan Hari Ini" value={data.summary.total_trips} icon="trip" />
        <SummaryCard label="Sedang Jalan" value={data.summary.running ?? 0} icon="car" tone="running" />
        <SummaryCard label="Standby" value={standbyCount} icon="user-check" tone="standby" />
        <SummaryCard label="Cuti" value={data.summary.on_leave ?? 0} icon="calendar-x" tone="cuti" />
      </dl>

      <section className="section" aria-labelledby="drivers-title">
        <div className="section__titles">
          <h2 id="drivers-title" className="section__title">Driver</h2>
          <p className="section__desc">{data.drivers.filter((c) => !isUnlinked(c)).length} Driver Aktif</p>
        </div>
        {data.drivers.length === 0 ? (
          <p className="panel__empty panel__empty--standalone">Driver yang aktif akan tampil di sini setelah admin menambahkannya.</p>
        ) : (
          <ul className="driver-grid">
            {data.drivers.map((card) => (
              <DriverCard key={card.driver.id} card={card} today={today} standbyText={standbyText} onOpen={openCard} />
            ))}
          </ul>
        )}
      </section>

      {data.drivers.length === 0 ? (
        <section className="panel" aria-labelledby="timeline-empty-title">
          <h2 id="timeline-empty-title" className="panel__title panel__title--card">Jadwal Hari Ini</h2>
          <p className="panel__empty">Jadwal muncul setelah ada driver dan pesanan.</p>
        </section>
      ) : (
        <Timeline drivers={drivers} items={data.timeline.items} onLeaveIds={onLeaveIds} date={today} nowIso={data.generated_at} onOpen={onOpen} />
      )}
    </>
  )
}
