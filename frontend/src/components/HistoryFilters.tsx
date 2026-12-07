import type { ReactNode } from 'react'
import { HISTORY_MAX_RANGE_DAYS } from '../config'
import type { ResourceState } from '../hooks/useResource'
import type { AdminDriversData } from '../api/types'
import type { HistoryFilters as Filters, HistoryStatus } from '../lib/historyQuery'
import { dateFilterLabel, HISTORY_STATUS_OPTIONS } from '../lib/historyQuery'
import { DateRangePopover } from './DateRangePopover'
import { SelectField, type SelectOption } from './Fields'
import { Icon } from './Icon'

interface Props {
  filters: Filters
  // Rentang yang dipakai saat belum ada pilihan tanggal.
  range: { from: string; to: string }
  drivers: ResourceState<AdminDriversData>
  today: string
  rangeProblem: string | null
  onChange: (next: Filters) => void
  // Tombol di bawah filter, mis. Ekspor Excel dan Tambah Perjalanan (PRD 18 T11). Tidak ada Hapus Filter di sini.
  actions?: ReactNode
  onRetryDrivers: () => void
}

// Driver dan Status memakai bentuk yang sama dengan tombol tanggal (btn secondary, tinggi sama).
const TRIGGER = 'btn btn--secondary btn--block field__trigger'

function driverOptions(drivers: Props['drivers'], selected: number | null): SelectOption[] {
  const options: SelectOption[] = [{ value: '', label: 'Semua Driver' }]
  if (drivers.status === 'ready') {
    for (const d of drivers.data.items) options.push({ value: String(d.id), label: `${d.name}${d.is_active ? '' : ' (nonaktif)'}` })
  } else if (selected !== null) {
    options.push({ value: String(selected), label: drivers.status === 'loading' ? 'Memuat driver...' : 'Driver terpilih' })
  }
  return options
}

export function HistoryFilters({ filters, range, drivers, today, rangeProblem, onChange, actions, onRetryDrivers }: Props) {
  return (
    <section className="panel" aria-label="Filter riwayat">
      <div className="filters">
        <div className="field">
          <label id="filter-driver-label" className="field__label" htmlFor="filter-driver">Driver</label>
          <SelectField
            id="filter-driver"
            labelId="filter-driver-label"
            value={filters.driverId === null ? '' : String(filters.driverId)}
            options={driverOptions(drivers, filters.driverId)}
            placeholder="Semua Driver"
            triggerClassName={TRIGGER}
            onChange={(v) => onChange({ ...filters, driverId: v ? Number(v) : null })}
          />
          {drivers.status === 'error' && (
            <p className="field__error" role="alert">
              <Icon name="overdue" size={14} />
              Daftar driver belum bisa dimuat.
              <button type="button" className="text-link text-link--button" onClick={onRetryDrivers}>Coba Lagi</button>
            </p>
          )}
        </div>

        <div className="field">
          <span className="field__label" id="filter-date-label">Tanggal</span>
          <div className="picker filters__date">
            <DateRangePopover
              align="left"
              triggerClassName="btn btn--secondary btn--block field__trigger"
              triggerProps={{ 'aria-labelledby': 'filter-date-label filter-date', id: 'filter-date' }}
              trigger={
                <>
                  <Icon name="calendar" size={18} />
                  {dateFilterLabel(range.from, range.to)}
                </>
              }
              value={{ start: range.from, end: range.to }}
              today={today}
              maxDays={HISTORY_MAX_RANGE_DAYS}
              onApply={({ start, end }) => onChange({ ...filters, from: start, to: end })}
            />
          </div>
          {rangeProblem && (
            <p className="field__error" role="alert">
              <Icon name="overdue" size={14} />
              {rangeProblem}
            </p>
          )}
        </div>

        <div className="field">
          <label id="filter-status-label" className="field__label" htmlFor="filter-status">Status</label>
          <SelectField
            id="filter-status"
            labelId="filter-status-label"
            value={filters.status ?? ''}
            options={HISTORY_STATUS_OPTIONS}
            placeholder="Semua"
            triggerClassName={TRIGGER}
            onChange={(v) => onChange({ ...filters, status: (v || null) as HistoryStatus | null })}
          />
        </div>

      </div>
      {actions && <div className="filters__actions">{actions}</div>}
    </section>
  )
}
