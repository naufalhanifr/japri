const EMAIL_PATTERN = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/
// Sama dengan aturan server (G2): 3-20 karakter huruf, angka, titik, strip.
export const NPP_PATTERN = /^[A-Za-z0-9.-]{3,20}$/

export interface LoginErrors {
  identifier?: string
  password?: string
}

export function validateLogin(identifier: string, password: string): LoginErrors {
  const errors: LoginErrors = {}
  const trimmed = identifier.trim()
  if (!trimmed) errors.identifier = 'NPP atau email wajib diisi.'
  else if (trimmed.includes('@') ? !EMAIL_PATTERN.test(trimmed) : !NPP_PATTERN.test(trimmed)) {
    errors.identifier = 'NPP atau email tidak valid. Contoh: 100245 atau nama@contoh.id'
  }
  if (!password) errors.password = 'Password wajib diisi.'
  return errors
}

export function waitLabel(seconds: number): string {
  if (seconds < 60) return 'kurang dari satu menit'
  return `${Math.ceil(seconds / 60)} menit`
}

export function safeReturnPath(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') && !value.includes('\\') && !value.startsWith('/login') && !value.startsWith('/masuk')
    ? value
    : '/'
}
