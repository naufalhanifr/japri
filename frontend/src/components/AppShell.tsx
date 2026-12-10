import { Fragment, useEffect, useId, useRef, useState, type ReactNode } from 'react'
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
  { to: '/admin/booking', label: 'Pesan Driver', icon: 'calendar' },
  { to: '/riwayat', label: 'Pesanan', icon: 'history' },
]
// Menu induk Kelola (ARD 37 H8): submenu tanpa ikon; urutan di sidebar: Dashboard, Pesan Driver, Kelola, Pesanan.
const KELOLA: { to: string; label: string; superadminOnly?: boolean }[] = [
  { to: '/admin/driver', label: 'Driver' },
  { to: '/admin/pegawai', label: 'Pegawai' },
  { to: '/admin/kategori', label: 'Kategori Tujuan' },
  { to: '/admin/divisi', label: 'Divisi' },
  // Hanya superadmin (PRD 17 S8); disaring di AppShell.
  { to: '/admin/admin', label: 'Admin', superadminOnly: true },
]
const KELOLA_AFTER = '/admin/booking'
const EMPLOYEE_LINKS: NavItem[] = [
  DASHBOARD,
  { to: '/pegawai/booking', label: 'Pesan Driver', icon: 'calendar' },
  { to: '/pegawai/riwayat', label: 'Pesanan', icon: 'history' },
]

// Driver hanya melihat (PRD 19 U1).
const DRIVER_LINKS: NavItem[] = [
  DASHBOARD,
  { to: '/driver/pesanan', label: 'Pesanan', icon: 'history' },
  { to: '/profil', label: 'Profil', icon: 'user' },
]

function Brand() {
  return (
    <NavLink to="/" className="brand">
      <img className="brand__logo" src="/favicon.svg" alt="" width="40" height="40" />
      <span className="brand__name">JAPRI</span>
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
  // null: ikuti halaman (terbuka bila submenu aktif); true/false: pilihan pengguna sampai pindah halaman.
  const [kelolaOpen, setKelolaOpen] = useState<boolean | null>(null)
  const kelolaId = useId()
  const kelolaItems = KELOLA.filter((item) => !item.superadminOnly || (state.status === 'admin' && state.admin.is_superadmin))
  const kelolaActive = kelolaItems.some((item) => location.pathname === item.to || location.pathname.startsWith(`${item.to}/`))
  const kelolaExpanded = kelolaOpen ?? kelolaActive
  const menuButton = useRef<HTMLButtonElement>(null)
  const drawerId = useId()
  const links = state.status === 'admin' ? ADMIN_LINKS : state.status === 'employee' && !state.employee.must_change_password ? EMPLOYEE_LINKS
    : state.status === 'driver' && !state.driver.must_change_password ? DRIVER_LINKS : [DASHBOARD]

  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setOpen(false)
    setKelolaOpen(null)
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
      <header className="topbar">
        <Brand />
        <div className="topbar__end">
          {state.status === 'anonymous' && <ButtonLink to="/login" className="topbar__login">Login</ButtonLink>}
          {(state.status === 'admin' || state.status === 'employee' || state.status === 'driver') && <ProfileMenu />}
          <button
            ref={menuButton}
            type="button"
            className="icon-button topbar__menu"
            aria-label="Menu"
            aria-expanded={open}
            aria-controls={drawerId}
            onClick={() => (open ? close() : setOpen(true))}
          >
            <Icon name={open ? 'close' : 'menu'} size={20} />
          </button>
        </div>
      </header>
      <aside id={drawerId} className={`sidebar${open ? ' is-open' : ''}`}>
        <nav aria-label="Menu Utama">
          <ul className="sidebar__list">
            {links.map((link) => (
              <Fragment key={link.to}>
                <li>
                  <NavLink to={link.to} end={link.end} className="sidebar__link">
                    <Icon name={link.icon} size={16} />
                    {link.label}
                  </NavLink>
                </li>
                {state.status === 'admin' && link.to === KELOLA_AFTER && (
                  <li>
                    <button
                      type="button"
                      className={`sidebar__link sidebar__parent${kelolaActive ? ' active' : ''}`}
                      aria-expanded={kelolaExpanded}
                      aria-controls={kelolaId}
                      onClick={() => setKelolaOpen(!kelolaExpanded)}
                    >
                      <Icon name="sliders" size={16} />
                      Kelola
                      <span className={`sidebar__chevron${kelolaExpanded ? ' is-open' : ''}`}><Icon name="chevron" size={16} /></span>
                    </button>
                    {kelolaExpanded && (
                      <ul id={kelolaId} className="sidebar__sub">
                        {kelolaItems.map((item) => (
                          <li key={item.to}>
                            <NavLink to={item.to} className="sidebar__link sidebar__link--sub">{item.label}</NavLink>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                )}
              </Fragment>
            ))}
          </ul>
        </nav>
      </aside>
      {open && <div className="sidebar-scrim" aria-hidden="true" onClick={close} />}
      <div className="shell__col">{children}</div>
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
  const name = state.status === 'admin' ? state.admin.display_name : state.status === 'employee' ? state.employee.display_name : state.status === 'driver' ? state.driver.display_name : ''
  const role = state.status === 'admin' ? 'Admin' : state.status === 'driver' ? 'Driver' : 'Pegawai'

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
        <span className={`avatar${role === 'Driver' ? ' avatar--driver' : ''}`} aria-hidden="true">{initials(name)}</span>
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
