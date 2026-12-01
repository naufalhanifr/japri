const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/

export interface LoginErrors {
  email?: string
  password?: string
}

export function validateLogin(email: string, password: string): LoginErrors {
  const errors: LoginErrors = {}
  const trimmed = email.trim()
  if (!trimmed) errors.email = 'Email wajib diisi.'
  else if (!EMAIL_PATTERN.test(trimmed)) errors.email = 'Format email tidak valid. Contoh: nama@contoh.id'
  if (!password) errors.password = 'Password wajib diisi.'
  return errors
}

export function waitLabel(seconds: number): string {
  if (seconds < 60) return 'kurang dari satu menit'
  return `${Math.ceil(seconds / 60)} menit`
}

export function safeReturnPath(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.startsWith('/login') && !value.startsWith('/masuk')
    ? value
    : '/'
}
