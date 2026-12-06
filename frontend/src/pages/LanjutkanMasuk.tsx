import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Banner } from '../components/Banner'
import { Button } from '../components/Button'
import { usePageTitle } from '../hooks/usePageTitle'

const TOKEN = /^[A-Za-z0-9_-]{16,128}$/

type Step = 'ready' | 'loading' | 'invalid' | 'error'

// Tautan sekali pakai dari bot (/booking): GET tidak menyentuh token, jadi penukaran hanya lewat tombol ini (POST).
// Server membalas 303: ke /admin/booking bila sukses, ke /login tanpa rincian bila token tidak berlaku.
export function LanjutkanMasuk() {
  usePageTitle('Lanjutkan Masuk')
  const { token = '' } = useParams()
  const [step, setStep] = useState<Step>(TOKEN.test(token) ? 'ready' : 'invalid')

  const exchange = async () => {
    setStep('loading')
    try {
      const response = await fetch(`/api/admin/telegram-login/${encodeURIComponent(token)}`, { method: 'POST', credentials: 'same-origin' })
      if (response.redirected && new URL(response.url).pathname === '/admin/booking') {
        // Muat penuh agar sesi baru terbaca.
        window.location.assign('/admin/booking')
        return
      }
      setStep(response.redirected && new URL(response.url).pathname === '/login' ? 'invalid' : 'error')
    } catch {
      setStep('error')
    }
  }

  return (
    <main id="main" className="page page--auth" tabIndex={-1}>
      <div className="auth-card">
        <div>
          <h1 className="auth-card__title">Lanjutkan Masuk</h1>
          <p className="auth-card__lead">Anda membuka tautan dari bot Telegram.</p>
        </div>
        {step === 'invalid' && (
          <Banner tone="warning" icon="scheduled" title="Tautan Tidak Berlaku">
            Tautan sudah kedaluwarsa atau sudah dipakai. Kirim /booking ke bot lagi untuk tautan baru.
          </Banner>
        )}
        {step === 'error' && (
          <Banner tone="danger" icon="offline" title="Belum Bisa Masuk">Koneksi bermasalah. Coba lagi.</Banner>
        )}
        {step !== 'invalid' && (
          <Button variant="primary" className="btn--full" disabled={step === 'loading'} aria-busy={step === 'loading'} onClick={() => void exchange()}>
            {step === 'loading' ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Memproses...
              </>
            ) : (
              'Lanjutkan masuk'
            )}
          </Button>
        )}
        <Link to={step === 'invalid' ? '/login' : '/'} className="text-link auth-card__back">{step === 'invalid' ? 'Login dengan akun' : 'Kembali ke Dashboard'}</Link>
      </div>
    </main>
  )
}
