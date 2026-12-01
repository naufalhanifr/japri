import { Icon, type IconName } from './Icon'

export function SummaryCard({
  label,
  value,
  icon,
  tone,
}: {
  label: string
  value: number | string
  icon: IconName
  tone?: 'running' | 'standby' | 'cuti'
}) {
  return (
    <div className={`summary-card${tone ? ` summary-card--${tone}` : ''}`}>
      <dt className="summary-card__label">
        <Icon name={icon} size={16} />
        {label}
      </dt>
      <dd className="summary-card__value">{value}</dd>
    </div>
  )
}
