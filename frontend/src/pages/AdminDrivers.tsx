import { useId, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { fetchAdminDrivers } from '../api/admin'
import type { AdminDriver } from '../api/types'
import { Avatar } from '../components/Avatar'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { Icon } from '../components/Icon'
import { StatusBadge } from '../components/StatusBadge'
import { usePageTitle } from '../hooks/usePageTitle'
import { useResource } from '../hooks/useResource'
import { driverActions, formatPhone, needsTelegram, type DriverAction } from '../lib/drivers'

const UNLINKED = 'belum_terhubung'

export type PendingAction = { action: DriverAction | 'create'; driver: AdminDriver | null }

export function AdminDrivers() {
  usePageTitle('Kelola driver')
  const { state, reload } = useResource('drivers', fetchAdminDrivers)
  const [search, setSearch] = useSearchParams()
  // shortcut: aksi belum membuka dialog; S9, S10, dan S11 menyusul di JAPRI-76, 77, dan 78.
  const [, setPending] = useState<PendingAction | null>(null)

  const drivers = state.status === 'ready' ? state.data.items : []
  const unlinked = drivers.filter(needsTelegram)
  const onlyUnlinked = search.get('telegram') === UNLINKED && unlinked.length > 0
  const shown = onlyUnlinked ? unlinked : drivers
  const setFilter = (next: boolean) => setSearch(next ? { telegram: UNLINKED } : {}, { replace: true })
  const create = () => setPending({ action: 'create', driver: null })

  return (
    <main id="main" className="page" tabIndex={-1}>
      <div className="page__title-row page__title-row--inline">
        <div>
          <h1 className="page__title">Kelola driver</h1>
          <p className="page__lead">
            {state.status === 'ready' && `${drivers.length} driver terdaftar. `}Hanya admin yang melihat kontak.
          </p>
        </div>
        <Button variant="primary" className="page__action" onClick={create}>Tambah driver</Button>
      </div>

      {state.status === 'loading' && <DriverListSkeleton />}

      {state.status === 'error' && (
        <section className="state-panel state-panel--center" role="alert">
          <span className="state-panel__icon state-panel__icon--danger"><Icon name="overdue" size={20} /></span>
          <h2 className="state-panel__title">Daftar driver belum bisa dimuat</h2>
          <p className="state-panel__body">Periksa koneksi, lalu coba lagi.</p>
          <Button variant="primary" onClick={reload}>Coba lagi</Button>
        </section>
      )}

      {state.status === 'ready' && drivers.length === 0 && (
        <section className="state-panel state-panel--center">
          <span className="state-panel__icon"><Icon name="car" size={20} /></span>
          <h2 className="state-panel__title">Belum ada driver</h2>
          <p className="state-panel__body">Tambahkan driver pertama untuk mulai membuat booking.</p>
          <Button variant="primary" onClick={create}>Tambah driver</Button>
        </section>
      )}

      {drivers.length > 0 && (
        <>
          {unlinked.length > 0 && (
            <Banner tone="warning" title={`${unlinked.length} driver belum terhubung ke Telegram`}>
              Driver ini belum bisa menerima pesan booking.
            </Banner>
          )}
          <fieldset className="choice-cards">
            <legend className="visually-hidden">Tampilkan</legend>
            <label className={onlyUnlinked ? '' : 'is-selected'}>
              <input type="radio" name="driver-filter" checked={!onlyUnlinked} onChange={() => setFilter(false)} />
              Semua driver ({drivers.length})
            </label>
            <label className={onlyUnlinked ? 'is-selected' : ''}>
              <input
                type="radio"
                name="driver-filter"
                checked={onlyUnlinked}
                disabled={unlinked.length === 0}
                onChange={() => setFilter(true)}
              />
              Belum terhubung Telegram ({unlinked.length})
            </label>
          </fieldset>
          <ul className="admin-driver-list">
            {shown.map((driver) => (
              <li key={driver.id}>
                <DriverRow driver={driver} onAction={(action) => setPending({ action, driver })} />
              </li>
            ))}
          </ul>
        </>
      )}
    </main>
  )
}

function DriverRow({ driver, onAction }: { driver: AdminDriver; onAction: (action: DriverAction) => void }) {
  const nameId = useId()
  return (
    <article className={`admin-driver${driver.is_active ? '' : ' admin-driver--inactive'}`} aria-labelledby={nameId}>
      <div className="admin-driver__head">
        <Avatar name={driver.name} />
        <div className="admin-driver__who">
          <h2 id={nameId} className="admin-driver__name">{driver.name}</h2>
          <p className="admin-driver__alias">Kode perintah /{driver.command_alias}</p>
        </div>
        <div className="admin-driver__badges">
          <StatusBadge kind={driver.is_active ? 'aktif' : 'nonaktif'} />
          {driver.is_active && driver.is_on_leave && <StatusBadge kind="cuti" />}
        </div>
      </div>
      <dl className="admin-driver__facts">
        <div>
          <dt><Icon name="lock" size={12} />Kontak (hanya admin)</dt>
          <dd>{formatPhone(driver.phone)}</dd>
        </div>
        <div>
          <dt>Kendaraan</dt>
          <dd>{driver.vehicle_type} · {driver.vehicle_plate}</dd>
        </div>
        <div>
          <dt>Telegram</dt>
          <dd><StatusBadge kind={driver.telegram.linked ? 'terhubung' : 'belum_terhubung'} /></dd>
        </div>
        <div>
          <dt>Booking belum selesai</dt>
          <dd>{driver.open_bookings_count}</dd>
        </div>
      </dl>
      {needsTelegram(driver) && (
        <Banner tone="warning" title="Belum terhubung ke Telegram">
          Minta driver membuka bot dan menekan Start. Pesan booking tidak bisa terkirim sebelum itu.
        </Banner>
      )}
      <div className="admin-driver__actions">
        {driverActions(driver).map(({ action, label }) => (
          <Button
            key={action}
            className={`btn--small${action === 'deactivate' ? ' btn--danger-line' : ''}`}
            aria-label={`${label} ${driver.name}`}
            onClick={() => onAction(action)}
          >
            {label}
          </Button>
        ))}
      </div>
    </article>
  )
}

function DriverListSkeleton() {
  return (
    <div className="admin-driver-list" aria-busy="true" aria-label="Memuat daftar driver">
      {[0, 1, 2].map((i) => (
        <div key={i} className="admin-driver">
          <div className="admin-driver__head">
            <span className="skeleton avatar" />
            <div className="admin-driver__who skeleton-stack">
              <span className="skeleton skeleton--line skeleton--short" />
            </div>
          </div>
          <div className="admin-driver__facts">
            {[0, 1, 2, 3].map((j) => <span key={j} className="skeleton skeleton--line" />)}
          </div>
        </div>
      ))}
    </div>
  )
}
