import type { ButtonHTMLAttributes } from 'react'
import { Icon, type IconName } from './Icon'

// Tombol aksi tabel hanya berisi ikon: nama aksesibel dan tooltip memakai `label`.
export function IconButton({
  icon,
  label,
  tone = 'default',
  className,
  type = 'button',
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label' | 'title'> & { icon: IconName; label: string; tone?: 'default' | 'danger' }) {
  return (
    <button type={type} className={`icon-action${tone === 'danger' ? ' icon-action--danger' : ''}${className ? ` ${className}` : ''}`} aria-label={label} data-tip={label} {...rest}>
      <Icon name={icon} size={16} />
    </button>
  )
}
