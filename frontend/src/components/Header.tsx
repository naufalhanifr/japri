import { useEffect, useId, useRef, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Button, ButtonLink } from './Button'
import { Icon } from './Icon'
import { useToast } from './Toast'

const ADMIN_LINKS = [
  { to: '/', label: 'Dashboard', end: true },
  { to: '/admin/booking', label: 'Booking', end: false },
  { to: '/admin/driver', label: 'Kelola Driver', end: false },
  { to: '/admin/pegawai', label: 'Kelola Pegawai', end: false },
  { to: '/riwayat', label: 'Riwayat', end: false },
]

// Pengunjung tidak punya menu: Dashboard adalah halaman utamanya dan Riwayat hanya untuk admin (ARD bagian 17, butir 3).
const PUBLIC_LINKS: typeof ADMIN_LINKS = []
const EMPLOYEE_LINKS = [
  { to: '/pegawai/booking', label: 'Booking', end: false },
  { to: '/pegawai/jadwal', label: 'Jadwal Hari Ini', end: false },
  { to: '/pegawai/riwayat', label: 'Riwayat Booking', end: false },
]

export function Header() {
  const [open, setOpen] = useState(false)
  const menuId = useId()
  const buttonRef = useRef<HTMLButtonElement>(null)
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const { state, logout } = useAuth()
  const [leaving, setLeaving] = useState(false)
  const admin = state.status === 'admin' ? state.admin : null
  const employee = state.status === 'employee' ? state.employee : null
  const links = admin ? ADMIN_LINKS : employee && !employee.must_change_password ? EMPLOYEE_LINKS : PUBLIC_LINKS
  const showLogin = state.status === 'anonymous' && location.pathname !== '/login'
  const [lastPath, setLastPath] = useState(location.pathname)

  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const onLogout = async () => {
    setLeaving(true)
    try {
      await logout()
      navigate('/', { replace: true })
    } catch {
      toast('Belum bisa keluar. Coba lagi.', 'error')
    } finally {
      setLeaving(false)
    }
  }

  return (
    <header className={admin || employee ? 'site-header site-header--admin' : 'site-header'}>
      <div className="site-header__bar">
        <NavLink to="/" className="site-header__brand">
          <img className="site-header__logo" src="/favicon.svg" alt="" width="36" height="36" />
          <span className="site-header__brand-text">
            <span className="site-header__name">JAPRI</span>
            <span className="site-header__tagline">Jadwal Pemakaian dan Riwayat Pengemudi</span>
          </span>
        </NavLink>
        <button
          ref={buttonRef}
          type="button"
          className="site-header__menu-button"
          aria-expanded={open}
          aria-controls={menuId}
          aria-label="Menu"
          onClick={() => setOpen((v) => !v)}
        >
          <Icon name={open ? 'close' : 'menu'} size={20} />
        </button>
        <nav id={menuId} className={`site-header__nav${open ? ' is-open' : ''}`} aria-label="Menu utama">
          {links.length > 0 && (
            <div className="site-header__links">
              {links.map((link) => (
                <NavLink key={link.to} to={link.to} end={link.end} className="site-header__link">
                  {link.label}
                </NavLink>
              ))}
            </div>
          )}
          {(admin || employee) && (
            <Button className="site-header__logout" onClick={onLogout} disabled={leaving}>
              Keluar
            </Button>
          )}
          {showLogin && (
            <ButtonLink to="/login" className="site-header__login">
              Login
            </ButtonLink>
          )}
        </nav>
      </div>
    </header>
  )
}
