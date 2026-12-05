import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { initials } from '../lib/format'
import { ButtonLink } from './Button'
import { Icon, type IconName } from './Icon'
import { useToast } from './Toast'

interface NavItem { to: string; label: string; icon: IconName; end?: boolean }

const DASHBOARD: NavItem = { to: '/', label: 'Dashboard', icon: 'dashboard', end: true }
const ADMIN_LINKS: NavItem[] = [
  DASHBOARD,
  { to: '/admin/booking', label: 'Booking', icon: 'calendar' },
  { to: '/admin/driver', label: 'Kelola Driver', icon: 'car' },
  { to: '/admin/pegawai', label: 'Kelola Pegawai', icon: 'users' },
  { to: '/admin/kategori', label: 'Kelola Kategori Tujuan', icon: 'tag' },
  { to: '/riwayat', label: 'Riwayat', icon: 'clock' },
]
const EMPLOYEE_LINKS: NavItem[] = [
  DASHBOARD,
  { to: '/pegawai/booking', label: 'Booking', icon: 'calendar' },
  { to: '/pegawai/riwayat', label: 'Riwayat', icon: 'clock' },
]

function Brand() {
  return (
    <NavLink to="/" className="brand">
      <img className="brand__logo" src="/favicon.svg" alt="" width="36" height="36" />
      <span className="brand__text">
        <span className="brand__name">JAPRI</span>
        <span className="brand__tagline">Jadwal Pemakaian dan Riwayat Pengemudi</span>
      </span>
    </NavLink>
  )
}

// Sidebar tetap di layar 1024 px ke atas, laci dari kiri di bawahnya (S14).
// Pengunjung dan pegawai yang wajib mengganti sandi hanya melihat Dashboard.
export function AppShell({ children }: { children: ReactNode }) {
  const { state } = useAuth()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [lastPath, setLastPath] = useState(location.pathname)
  const menuButton = useRef<HTMLButtonElement>(null)
  const drawerId = useId()
  const links = state.status === 'admin' ? ADMIN_LINKS : state.status === 'employee' && !state.employee.must_change_password ? EMPLOYEE_LINKS : [DASHBOARD]

  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      menuButton.current?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  const close = () => {
    setOpen(false)
    menuButton.current?.focus()
  }

  return (
    <div className="shell">
      <aside id={drawerId} className={`sidebar${open ? ' is-open' : ''}`}>
        <div className="sidebar__head">
          <Brand />
          <button type="button" className="icon-button sidebar__close" aria-label="Tutup menu" onClick={close}>
            <Icon name="close" size={16} />
          </button>
        </div>
        <nav aria-label="Menu utama">
          <ul className="sidebar__list">
            {links.map((link) => (
              <li key={link.to}>
                <NavLink to={link.to} end={link.end} className="sidebar__link">
                  <Icon name={link.icon} size={16} />
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
      </aside>
      {open && <div className="sidebar-scrim" aria-hidden="true" onClick={close} />}
      <div className="shell__col">
        <header className="topbar">
          <button
            ref={menuButton}
            type="button"
            className="icon-button topbar__menu"
            aria-label="Menu"
            aria-expanded={open}
            aria-controls={drawerId}
            onClick={() => setOpen(true)}
          >
            <Icon name="menu" size={20} />
          </button>
          <div className="topbar__brand"><Brand /></div>
          <div className="topbar__end">
            {state.status === 'anonymous' && <ButtonLink to="/login" className="topbar__login">Login</ButtonLink>}
            {(state.status === 'admin' || state.status === 'employee') && <ProfileMenu />}
          </div>
        </header>
        {children}
      </div>
    </div>
  )
}

function ProfileMenu() {
  const { state, logout } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [lastPath, setLastPath] = useState(location.pathname)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const panelId = useId()
  const name = state.status === 'admin' ? state.admin.display_name : state.status === 'employee' ? state.employee.display_name : ''
  const role = state.status === 'admin' ? 'Admin' : 'Pegawai'

  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      button.current?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const onLogout = async () => {
    setLeaving(true)
    try {
      await logout()
      navigate('/', { replace: true })
    } catch {
      toast('Belum bisa keluar. Coba lagi.', 'error')
      setLeaving(false)
    }
  }

  return (
    <div ref={root} className="profile">
      <button
        ref={button}
        type="button"
        className="profile__button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-current={location.pathname === '/profil' ? 'page' : undefined}
        aria-label={`Menu profil ${name}`}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="avatar" aria-hidden="true">{initials(name)}</span>
        <span className="profile__text">
          <span className="profile__name">{name}</span>
          <span className="profile__role">{role}</span>
        </span>
        <Icon name="chevron" size={16} />
      </button>
      {open && (
        <div id={panelId} className="profile__menu">
          <div className="profile__identity">
            <span className="profile__name">{name}</span>
            <span className="profile__role">{role}</span>
          </div>
          <Link to="/profil" className="profile__item">
            <Icon name="user" size={16} />
            Profil
          </Link>
          <button type="button" className="profile__item" disabled={leaving} onClick={onLogout}>
            <Icon name="logout" size={16} />
            Keluar
          </button>
        </div>
      )}
    </div>
  )
}
