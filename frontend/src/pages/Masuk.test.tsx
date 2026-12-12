import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sessionRequest, setCsrfToken } from '../api/session'
import { App } from '../App'
import { dashboard } from '../test-fixtures'

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers })
const apiError = (status: number, code: string, headers: Record<string, string> = {}) =>
  json({ error: { code, message: code, details: null } }, status, headers)

const admin = { id: 1, email: 'admin@contoh.id', display_name: 'Nama Admin' }

interface Server {
  sessionActive: boolean
  login: () => Response
  calls: { method: string; path: string; csrf: string | null; body: string | null }[]
}

function stubServer(overrides: Partial<Server> = {}) {
  const server: Server = {
    sessionActive: false,
    login: () => json({ role: 'admin', account: admin, csrf_token: 'csrf-abc' }),
    calls: [],
    ...overrides,
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input), 'http://localhost').pathname
      const headers = (init?.headers ?? {}) as Record<string, string>
      server.calls.push({
        method: init?.method ?? 'GET',
        path,
        csrf: headers['X-CSRF-Token'] ?? null,
        body: typeof init?.body === 'string' ? init.body : null,
      })
      if (path === '/api/admin/me') {
        return server.sessionActive ? json({ admin, csrf_token: 'csrf-abc' }) : apiError(401, 'unauthenticated')
      }
      if (path === '/api/login') {
        const response = server.login()
        if (response.ok) server.sessionActive = true
        return response
      }
      if (path === '/api/admin/logout') {
        server.sessionActive = false
        return new Response(null, { status: 204 })
      }
      if (path.startsWith('/api/admin/')) {
        // Bentuk daftar kosong, cukup untuk halaman admin mana pun.
        return server.sessionActive
          ? json({ items: [], page: 1, page_size: 20, total: 0, failed_count: 0, summary: { running: 0, standby: 0, on_leave: 0 } })
          : apiError(401, 'session_expired')
      }
      if (path === '/api/public/dashboard') return json(dashboard())
      if (path === '/api/public/drivers') return json({ items: [] })
      return json({ items: [], page: 1, page_size: 20, total: 0 })
    }),
  )
  return server
}

function renderApp(url = '/login') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <App />
    </MemoryRouter>,
  )
}

async function fillAndSubmit(identifier = 'admin@contoh.id', password = 'rahasia-benar') {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('NPP atau Email'), identifier)
  await user.type(screen.getByLabelText('Password', { selector: 'input' }), password)
  await user.click(screen.getByRole('button', { name: 'Login' }))
  return user
}

beforeEach(() => setCsrfToken(null))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  localStorage.clear()
  sessionStorage.clear()
})

describe('S4 Login', () => {
  it('focuses the identifier field and shows the public menu without admin items', async () => {
    stubServer()
    renderApp()
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(screen.getByLabelText('NPP atau Email')).toHaveFocus()
    expect(screen.queryByRole('link', { name: 'Pesan Driver' })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Dashboard' })).toBeInTheDocument()
  })

  it('shows one neutral message after a failed Telegram link', async () => {
    stubServer()
    renderApp('/login?tautan=tidak-berlaku')
    expect(await screen.findByText('Tautan masuk tidak berlaku. Login dengan akun Anda, atau minta tautan baru dari bot.')).toBeInTheDocument()
  })

  it('shows the failed-link message even when an admin session already exists', async () => {
    stubServer({ sessionActive: true })
    renderApp('/login?tautan=tidak-berlaku')
    expect(await screen.findByText('Tautan masuk tidak berlaku. Login dengan akun Anda, atau minta tautan baru dari bot.')).toBeInTheDocument()
  })

  it('blocks invalid input before calling the API', async () => {
    const server = stubServer()
    renderApp()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('NPP atau Email'), 'admin@contoh')
    await user.click(screen.getByRole('button', { name: 'Login' }))
    expect(screen.getByText(/NPP atau email tidak valid/)).toBeInTheDocument()
    expect(screen.getByText('Password wajib diisi.')).toBeInTheDocument()
    expect(screen.getByLabelText('NPP atau Email')).toBeInvalid()
    expect(server.calls.filter((c) => c.path === '/api/login')).toHaveLength(0)
  })

  it('logs in, lands in Mode Admin, and keeps the password out of storage, URL and console', async () => {
    const consoleSpies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m))
    const server = stubServer()
    renderApp()
    await fillAndSubmit('Admin@Contoh.id', 'rahasia-benar')

    expect(await screen.findByRole('button', { name: /^Menu profil/ })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Pesan Driver' })).toHaveAttribute('href', '/admin/booking')
    await userEvent.click(screen.getByRole('button', { name: 'Kelola' }))
    expect(screen.getByRole('link', { name: 'Driver' })).toHaveAttribute('href', '/admin/driver')
    expect(screen.getByRole('link', { name: 'Pegawai' })).toHaveAttribute('href', '/admin/pegawai')
    expect(screen.getByRole('link', { name: 'Kategori Tujuan' })).toHaveAttribute('href', '/admin/kategori')
    expect(screen.getByRole('button', { name: /^Menu profil/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Login' })).not.toBeInTheDocument()

    const login = server.calls.find((c) => c.path === '/api/login')!
    expect(JSON.parse(login.body!)).toEqual({ identifier: 'Admin@Contoh.id', password: 'rahasia-benar' })

    const dump = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + window.location.href
    expect(dump).not.toContain('rahasia-benar')
    for (const spy of consoleSpies) expect(JSON.stringify(spy.mock.calls)).not.toContain('rahasia-benar')
  })

  it('shows a generic message on wrong credentials, keeps the email, clears the password', async () => {
    stubServer({ login: () => apiError(401, 'invalid_credentials') })
    renderApp()
    await fillAndSubmit('admin@contoh.id', 'salah-sekali')

    expect(await screen.findByText('Login Gagal')).toBeInTheDocument()
    expect(screen.getByLabelText('NPP atau Email')).toHaveValue('admin@contoh.id')
    expect(screen.getByLabelText('Password', { selector: 'input' })).toHaveValue('')
    expect(screen.getByLabelText('Password', { selector: 'input' })).toHaveFocus()
    expect(screen.queryByRole('button', { name: /^Menu profil/ })).not.toBeInTheDocument()
  })

  it('shows the wait time from Retry-After on 429 and locks the button until it passes', async () => {
    stubServer({ login: () => apiError(429, 'too_many_attempts', { 'Retry-After': '120' }) })
    renderApp()
    await fillAndSubmit()

    expect(await screen.findByText('Terlalu Banyak Percobaan')).toBeInTheDocument()
    expect(screen.getByText('Terlalu banyak percobaan. Coba lagi dalam 2 menit.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Login' })).toBeDisabled()
    expect(screen.getByLabelText('NPP atau Email')).toHaveValue('admin@contoh.id')
  })

  it('unlocks the button when the wait time is over', async () => {
    // shouldAdvanceTime keeps userEvent and findBy* running; the 2 s wait is skipped by hand.
    vi.useFakeTimers({ shouldAdvanceTime: true })
    stubServer({ login: () => apiError(429, 'too_many_attempts', { 'Retry-After': '2' }) })
    renderApp()
    await fillAndSubmit()
    await screen.findByText('Terlalu Banyak Percobaan')
    expect(screen.getByRole('button', { name: 'Login' })).toBeDisabled()
    act(() => vi.advanceTimersByTime(3000))
    expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled()
  })

  it('keeps the email on a server error', async () => {
    stubServer({ login: () => apiError(500, 'internal_error') })
    renderApp()
    await fillAndSubmit('admin@contoh.id', 'rahasia')

    expect(await screen.findByText('Login Belum Bisa Diproses')).toBeInTheDocument()
    expect(screen.getByLabelText('NPP atau Email')).toHaveValue('admin@contoh.id')
    expect(screen.getByRole('button', { name: 'Login' })).toBeEnabled()
  })

  it('keeps the email when the network is down', async () => {
    const server = stubServer()
    renderApp()
    const user = userEvent.setup()
    await user.type(await screen.findByLabelText('NPP atau Email'), 'admin@contoh.id')
    await user.type(screen.getByLabelText('Password', { selector: 'input' }), 'rahasia')
    vi.mocked(fetch).mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })
    await user.click(screen.getByRole('button', { name: 'Login' }))
    expect(await screen.findByText('Login Belum Bisa Diproses')).toBeInTheDocument()
    expect(screen.getByLabelText('NPP atau Email')).toHaveValue('admin@contoh.id')
    expect(server.sessionActive).toBe(false)
  })

  it('locks the button and shows progress while the request is pending', async () => {
    let release: (r: Response) => void = () => {}
    stubServer()
    const base = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation((input, init) =>
      new URL(String(input), 'http://localhost').pathname === '/api/login'
        ? new Promise<Response>((resolve) => { release = resolve })
        : base(input, init),
    )
    renderApp()
    await fillAndSubmit()
    expect(await screen.findByRole('button', { name: /Memproses/ })).toBeDisabled()
    await act(async () => release(apiError(401, 'invalid_credentials')))
    expect(await screen.findByRole('button', { name: 'Login' })).toBeEnabled()
    expect(screen.getByText('Login Gagal')).toBeInTheDocument()
  })

  it('returns to the page that required admin after login', async () => {
    stubServer()
    renderApp('/admin/booking')
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
    await fillAndSubmit()
    expect(await screen.findByRole('heading', { name: 'Pesan Driver' })).toBeInTheDocument()
  })

  it('goes straight to the page when a session already exists', async () => {
    stubServer({ sessionActive: true })
    renderApp('/login')
    expect(await screen.findByRole('button', { name: /^Menu profil/ })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Login' })).not.toBeInTheDocument()
  })

  it('offers Login Admin to anonymous visitors on public pages', async () => {
    stubServer()
    renderApp('/')
    expect(await screen.findByRole('link', { name: 'Login' })).toHaveAttribute('href', '/login')
  })

  it('redirects the old /masuk link to /login with its query', async () => {
    stubServer()
    function Where() {
      const { pathname, search } = useLocation()
      return <output data-testid="where">{pathname + search}</output>
    }
    render(
      <MemoryRouter initialEntries={['/masuk?dari=telegram']}>
        <App />
        <Where />
      </MemoryRouter>,
    )
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/login?dari=telegram')
  })
})

describe('Keluar', () => {
  it('posts logout with the CSRF token, removes the admin header and returns to the dashboard', async () => {
    const server = stubServer()
    renderApp()
    const user = await fillAndSubmit()
    await screen.findByRole('button', { name: /^Menu profil/ })

    await user.click(screen.getByRole('button', { name: /^Menu profil/ }))
    await user.click(screen.getByRole('button', { name: 'Keluar' }))
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Menu profil/ })).not.toBeInTheDocument())

    const logout = server.calls.find((c) => c.path === '/api/admin/logout')!
    expect(logout.method).toBe('POST')
    expect(logout.csrf).toBe('csrf-abc')
    expect(screen.queryByRole('link', { name: 'Pesan Driver' })).not.toBeInTheDocument()
    expect(await screen.findByRole('link', { name: 'Login' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Login' })).not.toBeInTheDocument()
    expect(server.sessionActive).toBe(false)
  })

  it('ends on the public dashboard when logging out from a guarded admin page', async () => {
    stubServer({ sessionActive: true })
    renderApp('/admin/booking')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: /^Menu profil/ }))
    await user.click(screen.getByRole('button', { name: 'Keluar' }))
    expect(await screen.findByRole('link', { name: 'Login' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Login' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Pesan Driver' })).not.toBeInTheDocument()
  })

  it('stays in Mode Admin and says so when logout fails', async () => {
    stubServer()
    renderApp()
    const user = await fillAndSubmit()
    await screen.findByRole('button', { name: /^Menu profil/ })
    const base = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (input, init) =>
      new URL(String(input), 'http://localhost').pathname === '/api/admin/logout' ? apiError(500, 'internal_error') : base(input, init),
    )
    await user.click(screen.getByRole('button', { name: /^Menu profil/ }))
    await user.click(screen.getByRole('button', { name: 'Keluar' }))
    expect(await screen.findByText('Belum bisa keluar. Coba lagi.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^Menu profil/ })).toBeInTheDocument()
  })
})

describe('S12 Sesi berakhir', () => {
  it('opens the dialog on a 401 from any admin endpoint, then the login page with a notice', async () => {
    const server = stubServer()
    renderApp()
    const user = await fillAndSubmit()
    await screen.findByRole('button', { name: /^Menu profil/ })

    server.sessionActive = false
    await act(async () => {
      await sessionRequest('/api/admin/drivers').catch(() => {})
    })
    const dialog = await screen.findByRole('dialog', { name: 'Sesi Berakhir' })
    expect(dialog).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Menu profil/ })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Login ulang' }))
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(screen.getByText(/Sesi berakhir, silakan login lagi/)).toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.type(screen.getByLabelText('NPP atau Email'), 'admin@contoh.id')
    await user.type(screen.getByLabelText('Password', { selector: 'input' }), 'rahasia-benar')
    await user.click(screen.getByRole('button', { name: 'Login' }))
    expect(await screen.findByRole('button', { name: /^Menu profil/ })).toBeInTheDocument()
  })

  it('does not open the dialog for a visitor who never logged in', async () => {
    stubServer()
    renderApp('/')
    await screen.findByRole('link', { name: 'Login' })
    await act(async () => {
      await sessionRequest('/api/admin/drivers').catch(() => {})
    })
    expect(screen.queryByRole('dialog', { name: 'Sesi Berakhir' })).not.toBeInTheDocument()
  })

  it('shows the dialog over an admin page without redirecting before the user acknowledges', async () => {
    const server = stubServer({ sessionActive: true })
    renderApp('/admin/booking')
    await screen.findByRole('heading', { name: 'Pesan Driver' })
    server.sessionActive = false
    await act(async () => {
      await sessionRequest('/api/admin/bookings').catch(() => {})
    })
    expect(await screen.findByRole('dialog', { name: 'Sesi Berakhir' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Login' })).not.toBeInTheDocument()

    await userEvent.setup().click(screen.getByRole('button', { name: 'Login ulang' }))
    expect(await screen.findByRole('heading', { name: 'Login' })).toBeInTheDocument()
    expect(screen.getByText(/Sesi berakhir, silakan login lagi/)).toBeInTheDocument()
    server.sessionActive = true
    await fillAndSubmit()
    expect(await screen.findByRole('heading', { name: 'Pesan Driver' })).toBeInTheDocument()
  })
})

describe('Login satu kolom', () => {
  it('has no role dropdown, and the password can be shown and hidden', async () => {
    stubServer()
    renderApp()
    const user = userEvent.setup()
    await screen.findByLabelText('NPP atau Email')
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
    const password = screen.getByLabelText('Password', { selector: 'input' })
    expect(password).toHaveAttribute('type', 'password')
    await user.click(screen.getByRole('button', { name: 'Tampilkan Password' }))
    expect(password).toHaveAttribute('type', 'text')
    await user.click(screen.getByRole('button', { name: 'Sembunyikan Password' }))
    expect(password).toHaveAttribute('type', 'password')
  })

  it('logs an employee in with an NPP and opens the employee menu', async () => {
    stubServer({ login: () => json({ role: 'employee', account: { id: 5, npp: '100245', display_name: 'Sari Wulandari', division_id: 1, must_change_password: false }, csrf_token: 'c' }) })
    renderApp()
    const user = await fillAndSubmit('100245', 'rahasia-benar-sekali')
    await user.click(await screen.findByRole('button', { name: /^Menu profil Sari Wulandari/ }))
    expect(screen.getByRole('link', { name: 'Profil' })).toHaveAttribute('href', '/profil')
    expect(screen.getByRole('link', { name: 'Pesan Driver' })).toHaveAttribute('href', '/pegawai/booking')
    expect(screen.getByRole('link', { name: 'Pesanan' })).toHaveAttribute('href', '/pegawai/riwayat')
    expect(screen.queryByRole('button', { name: 'Kelola' })).not.toBeInTheDocument()
  })
})
