export type Role = 'admin' | 'employee' | 'driver'

// Beranda tiap peran: pegawai ke Pesan Driver, yang lain ke dashboard.
export const roleHome = (role: Role) => (role === 'employee' ? '/pegawai/booking' : '/')

// Halaman yang boleh dibuka tiap peran (JAPRI-213 F1, F13). Server tetap menolak yang lain; ini hanya untuk tampilan.
export function routeAllowed(role: Role, path: string): boolean {
  const pathname = path.split(/[?#]/)[0]
  if (pathname === '/' || pathname === '/profil') return true
  if (pathname.startsWith('/login') || pathname.startsWith('/masuk') || pathname.startsWith('/ganti-sandi')) return false
  if (role === 'employee') return pathname.startsWith('/pegawai/')
  if (role === 'driver') return pathname === '/driver/pesanan'
  return !pathname.startsWith('/pegawai/') && !pathname.startsWith('/driver/')
}

// Tujuan setelah login: rute awal bila sesuai peran, selain itu beranda peran.
export const afterLogin = (role: Role, from: unknown): string =>
  typeof from === 'string' && from.startsWith('/') && !from.startsWith('//') && !from.includes('\\') && routeAllowed(role, from) ? from : roleHome(role)
