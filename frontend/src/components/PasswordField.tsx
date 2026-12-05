import { useState } from 'react'
import { Icon } from './Icon'

// Isian password dengan tombol tampil/sembunyikan (PRD 15, butir 8). Dipakai di Login, Profil, dan dialog pegawai.
export function PasswordField({
  id,
  value,
  autoComplete,
  invalid,
  describedBy,
  maxLength = 1024,
  inputRef,
  onChange,
}: {
  id: string
  value: string
  autoComplete: 'current-password' | 'new-password'
  invalid?: boolean
  describedBy?: string
  maxLength?: number
  inputRef?: React.Ref<HTMLInputElement>
  onChange: (value: string) => void
}) {
  const [shown, setShown] = useState(false)
  return (
    <div className="password-field">
      <input
        ref={inputRef}
        id={id}
        type={shown ? 'text' : 'password'}
        className="field__input"
        autoComplete={autoComplete}
        maxLength={maxLength}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={invalid ? true : undefined}
        aria-describedby={describedBy}
      />
      <button type="button" className="password-field__toggle" aria-label={shown ? 'Sembunyikan password' : 'Tampilkan password'} aria-pressed={shown} onClick={() => setShown((v) => !v)}>
        <Icon name={shown ? 'eye-off' : 'eye'} size={16} />
      </button>
    </div>
  )
}
