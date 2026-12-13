import type { ReactNode } from 'react'

export type IconName =
  | 'running' | 'standby' | 'cuti' | 'scheduled' | 'done' | 'cancelled' | 'overdue'
  | 'info' | 'calendar' | 'prev' | 'next' | 'menu' | 'close' | 'lock' | 'logout' | 'offline'
  | 'link' | 'blocked' | 'car' | 'chevron' | 'trip' | 'user-check' | 'calendar-x'
  | 'dashboard' | 'users' | 'tag' | 'clock' | 'route' | 'user' | 'eye' | 'eye-off' | 'search' | 'edit' | 'trash' | 'key' | 'check' | 'sliders' | 'sort'

const SOLID = { fill: 'currentColor' }
const LINE = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'butt' as const, strokeLinejoin: 'miter' as const }

const GLYPHS: Record<IconName, ReactNode> = {
  running: <path d="M4.5 2.5v11l8.5-5.5z" {...SOLID} />,
  standby: <circle cx="8" cy="8" r="4.5" {...SOLID} />,
  cuti: (
    <>
      <circle cx="8" cy="8" r="5.25" {...LINE} />
      <path d="M8 2.75a5.25 5.25 0 0 0 0 10.5z" {...SOLID} />
    </>
  ),
  scheduled: (
    <>
      <circle cx="8" cy="8" r="5.25" {...LINE} />
      <path d="M8 4.8v3.5l2.2 1.3" {...LINE} strokeWidth={1.8} />
    </>
  ),
  done: <path d="M3 8.6l3.3 3.3L13.2 4.6" {...LINE} strokeWidth={2.4} />,
  cancelled: <path d="M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4" {...LINE} strokeWidth={2.4} />,
  overdue: (
    <>
      <path d="M8 1.6l6.8 12H1.2z" {...SOLID} />
      <path d="M8 6v3.6" stroke="var(--jp-white)" strokeWidth={1.8} />
      <circle cx="8" cy="11.6" r="1" fill="var(--jp-white)" />
    </>
  ),
  info: (
    <>
      <circle cx="8" cy="8" r="6.5" {...SOLID} />
      <path d="M8 7.2v4" stroke="var(--jp-white)" strokeWidth={1.8} />
      <circle cx="8" cy="4.9" r="1" fill="var(--jp-white)" />
    </>
  ),
  calendar: (
    <>
      <path d="M2.5 4.2h11v9.3h-11z" {...LINE} strokeWidth={1.6} />
      <path d="M2.5 7.2h11M5.2 2.2v3M10.8 2.2v3" {...LINE} strokeWidth={1.6} />
    </>
  ),
  prev: <path d="M10 3L5 8l5 5" {...LINE} strokeWidth={2.2} />,
  next: <path d="M6 3l5 5-5 5" {...LINE} strokeWidth={2.2} />,
  menu: <path d="M2 4h12M2 8h12M2 12h12" {...LINE} strokeWidth={2} />,
  close: <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" {...LINE} strokeWidth={2} />,
  lock: (
    <>
      <path d="M3 7.2h10v6.6H3z" {...LINE} strokeWidth={1.6} />
      <path d="M5.2 7.2V5a2.8 2.8 0 0 1 5.6 0v2.2" {...LINE} strokeWidth={1.6} />
    </>
  ),
  logout: (
    <>
      <path d="M6.5 2.5H2.5v11h4" {...LINE} strokeWidth={1.6} />
      <path d="M6.5 8h7M10.8 5.2L13.6 8l-2.8 2.8" {...LINE} strokeWidth={1.6} />
    </>
  ),
  sliders: (
    <>
      <path d="M2.5 5h11M2.5 11h11" {...LINE} strokeWidth={1.4} />
      <path d="M5 3v4M11 9v4" {...LINE} strokeWidth={1.4} />
    </>
  ),
  sort: <path d="M5 6l3-3 3 3M5 10l3 3 3-3" {...LINE} strokeWidth={1.4} />,
  chevron: <path d="M4 6l4 4 4-4" {...LINE} strokeWidth={1.6} />,
  dashboard: (
    <>
      <path d="M2.5 2.5H7V7H2.5zM9 2.5h4.5V7H9zM2.5 9H7v4.5H2.5zM9 9h4.5v4.5H9z" {...LINE} strokeWidth={1.5} strokeLinejoin="round" />
    </>
  ),
  users: (
    <>
      <circle cx="6" cy="5.5" r="2.3" {...LINE} strokeWidth={1.5} />
      <path d="M1.8 13c0-2.4 1.9-3.8 4.2-3.8s4.2 1.4 4.2 3.8M10.6 3.6a2.3 2.3 0 0 1 0 4.2M12.2 9.4c1.4.5 2.2 1.6 2.2 3.6" {...LINE} strokeWidth={1.5} />
    </>
  ),
  tag: (
    <>
      <path d="M2.5 2.5h5.2l5.8 5.8-5.2 5.2-5.8-5.8z" {...LINE} strokeWidth={1.5} />
      <circle cx="5.4" cy="5.4" r="0.9" {...SOLID} />
    </>
  ),
  clock: (
    <>
      <circle cx="8" cy="8" r="5.6" {...LINE} strokeWidth={1.5} />
      <path d="M8 4.6V8l2.3 1.5" {...LINE} strokeWidth={1.5} />
    </>
  ),
  // Menu Pesanan (Figma DS 7621:273): ikon route Lucide, grid 24 dikecilkan ke 16 px.
  route: (
    <g transform="scale(0.66667)" {...LINE} strokeWidth={2.25} strokeLinecap="round" strokeLinejoin="round">
      <circle cx="6" cy="19" r="3" />
      <path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15" />
      <circle cx="18" cy="5" r="3" />
    </g>
  ),
  user: (
    <>
      <circle cx="8" cy="5.4" r="2.6" {...LINE} strokeWidth={1.5} />
      <path d="M2.8 13.6c.4-2.5 2.5-3.9 5.2-3.9s4.8 1.4 5.2 3.9" {...LINE} strokeWidth={1.5} />
    </>
  ),
  eye: (
    <>
      <path d="M1.2 8s2.4-4.6 6.8-4.6S14.8 8 14.8 8s-2.4 4.6-6.8 4.6S1.2 8 1.2 8z" {...LINE} strokeWidth={1.5} />
      <circle cx="8" cy="8" r="1.9" {...LINE} strokeWidth={1.5} />
    </>
  ),
  'eye-off': (
    <>
      <path d="M2.4 2.4l11.2 11.2M6.6 3.6A7 7 0 0 1 8 3.4c4.4 0 6.8 4.6 6.8 4.6a11 11 0 0 1-2 2.5M4.1 5.1A11 11 0 0 0 1.2 8s2.4 4.6 6.8 4.6a7 7 0 0 0 2.2-.4" {...LINE} strokeWidth={1.5} />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4.3" {...LINE} strokeWidth={1.6} />
      <path d="M10.2 10.2l3.4 3.4" {...LINE} strokeWidth={1.6} />
    </>
  ),
  edit: <path d="M3 13l.8-3.2L10.6 3a1.4 1.4 0 0 1 2 0l.4.4a1.4 1.4 0 0 1 0 2L6.2 12.2zM9.4 4.2l2.4 2.4" {...LINE} strokeWidth={1.5} />,
  trash: <path d="M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v4M9 7v4" {...LINE} strokeWidth={1.5} />,
  key: (
    <>
      <circle cx="5" cy="8" r="2.5" {...LINE} strokeWidth={1.5} />
      <path d="M7.5 8H14M12 8v2.5M10 8v1.5" {...LINE} strokeWidth={1.5} />
    </>
  ),
  check: <path d="M3 8.5l3.2 3.2L13 5" {...LINE} strokeWidth={1.6} />,
  trip: (
    <>
      <circle cx="4" cy="12" r="1.6" {...LINE} strokeWidth={1.4} />
      <circle cx="12" cy="4" r="1.6" {...LINE} strokeWidth={1.4} />
      <path d="M5.6 12H10a2 2 0 0 0 0-4H6a2 2 0 0 1 0-4h4.4" {...LINE} strokeWidth={1.4} />
    </>
  ),
  'user-check': (
    <>
      <circle cx="6" cy="5" r="2.4" {...LINE} strokeWidth={1.4} />
      <path d="M1.8 13.5v-.8A3.2 3.2 0 0 1 5 9.5h2a3.2 3.2 0 0 1 3.2 3.2v.8" {...LINE} strokeWidth={1.4} />
      <path d="M10.8 6.8l1.3 1.3 2.4-2.6" {...LINE} strokeWidth={1.4} />
    </>
  ),
  'calendar-x': (
    <>
      <path d="M2.5 3.8h11v9.7h-11z" {...LINE} strokeWidth={1.4} />
      <path d="M2.5 6.8h11M5.2 2v2.8M10.8 2v2.8" {...LINE} strokeWidth={1.4} />
      <path d="M6.4 8.8l3.2 3.2M9.6 8.8l-3.2 3.2" {...LINE} strokeWidth={1.4} />
    </>
  ),
  link: (
    <>
      <path d="M6.6 9.4l2.8-2.8" {...LINE} strokeWidth={1.6} />
      <path d="M7.3 4.6l1.1-1.1a2.6 2.6 0 0 1 3.7 3.7l-1.1 1.1M8.7 11.4l-1.1 1.1a2.6 2.6 0 0 1-3.7-3.7l1.1-1.1" {...LINE} strokeWidth={1.6} />
    </>
  ),
  blocked: (
    <>
      <circle cx="8" cy="8" r="5.25" {...LINE} strokeWidth={1.6} />
      <path d="M4.3 4.3l7.4 7.4" {...LINE} strokeWidth={1.6} />
    </>
  ),
  car: (
    <>
      <path d="M2.5 11.5V8l1.6-3.7h7.8L13.5 8v3.5z" {...LINE} strokeWidth={1.6} />
      <path d="M2.5 8h11M4.5 11.5v1.5M11.5 11.5v1.5" {...LINE} strokeWidth={1.6} />
    </>
  ),
  offline: (
    <>
      <path d="M2 6.2a8.5 8.5 0 0 1 12 0M4.4 8.8a5.2 5.2 0 0 1 7.2 0" {...LINE} strokeWidth={1.6} />
      <circle cx="8" cy="11.6" r="1" {...SOLID} />
      <path d="M2.5 2.5l11 11" {...LINE} strokeWidth={1.8} />
    </>
  ),
}

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {GLYPHS[name]}
    </svg>
  )
}
