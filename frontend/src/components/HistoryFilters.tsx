import { HISTORY_MAX_RANGE_DAYS } from '../config'
import type { DriverOptionsState } from '../hooks/useHistory'
import type { HistoryFilters as Filters, HistoryStatus } from '../lib/historyQuery'
import { dateFilterLabel, hasFilters, HISTORY_STATUS_OPTIONS } from '../lib/historyQuery'
import { Button } from './Button'
import { DateRangePopover } from './DateRangePopover'
import { SelectField, type SelectOption } from './Fields'
import { Icon } from './Icon'

interface Props {
  filters: Filters
  drivers: DriverOptionsState
  today: string
  rangeProblem: string | null
  onChange: (next: Filters) => void
  onReset: () => void
  onRetryDrivers: () => void
}

// Driver dan Status memakai bentuk yang sama dengan tombol tanggal (btn secondary, tinggi sama).
const TRIGGER = 'btn btn--secondary btn--block field__trigger'

function driverOptions(drivers: DriverOptionsState, selected: number | null): SelectOption[] {
  const options: SelectOption[] = [{ value: '', label: 'Semua driver' }]
  if (drivers.status === 'loading' && selected !== null) options.push({ value: String(selected), label: 'Memuat driver...' })
  if (drivers.status === 'ready') {
    for (const d of drivers.drivers) options.push({ value: String(d.id), label: `${d.name}${d.is_active ? '' : ' (nonaktif)'}` })
  }
  if (drivers.status === 'error' && selected !== null) options.push({ value: String(selected), label: 'Driver terpilih' })
  return options
}

export function HistoryFilters({ filters, drivers, today, rangeProblem, onChange, onReset, onRetryDrivers }: Props) {
  const active = hasFilters(filters)
  const hasDates = filters.from !== null || filters.to !== null
  const value = filters.from && filters.to ? { start: filters.from, end: filters.to } : null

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
            placeholder="Semua driver"
            triggerClassName={TRIGGER}
            onChange={(v) => onChange({ ...filters, driverId: v ? Number(v) : null })}
          />
          {drivers.status === 'error' && (
            <p className="field__error" role="alert">
              <Icon name="overdue" size={14} />
              Daftar driver belum bisa dimuat.
              <button type="button" className="text-link text-link--button" onClick={onRetryDrivers}>Coba lagi</button>
            </p>
          )}
        </div>

        <div className="field">
          <span className="field__label" id="filter-date-label">Tanggal <span className="field__opt">(opsional)</span></span>
          <div className="picker filters__date">
            <DateRangePopover
              align="left"
              triggerClassName="btn btn--secondary btn--block"
              triggerProps={{ 'aria-labelledby': 'filter-date-label filter-date', id: 'filter-date' }}
              trigger={
                <>
                  <Icon name="calendar" size={18} />
                  {dateFilterLabel(filters.from, filters.to)}
                </>
              }
              value={value}
              today={today}
              maxDays={HISTORY_MAX_RANGE_DAYS}
              onApply={({ start, end }) => onChange({ ...filters, from: start, to: end })}
            />
          </div>
          {hasDates && (
            <button
              type="button"
              className="text-link text-link--button"
              onClick={() => onChange({ ...filters, from: null, to: null })}
            >
              Hapus tanggal
            </button>
          )}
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

        <div className="field filters__reset">
          <Button variant="secondary" disabled={!active} onClick={onReset}>Hapus filter</Button>
        </div>
      </div>
    </section>
  )
}
