import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/AuthContext'
import { Banner } from './Banner'
import { Button } from './Button'
import { Icon } from './Icon'
import { Popup } from './Popup'

export function SessionExpiredDialog() {
  const { state, acknowledgeExpired } = useAuth()
  const open = state.status === 'expired'
  const navigate = useNavigate()
  const location = useLocation()

  const proceed = () => {
    acknowledgeExpired()
    navigate('/login', { replace: true, state: { expired: true, from: location.pathname + location.search } })
  }

  if (!open) return null
  return (
    <Popup title="Sesi Berakhir" className="session-dialog" closeLabel="Tutup dan Buka Halaman Login" cancelable={false} onClose={proceed}>
      <Banner tone="warning" title="Silakan login lagi untuk melanjutkan.">
        Isian yang belum disimpan tidak ikut tersimpan, jadi perlu diisi ulang setelah login.
      </Banner>
      <div className="detail__actions">
        <Button variant="primary" onClick={proceed} autoFocus>
          <Icon name="lock" size={16} />
          Login ulang
        </Button>
      </div>
    </Popup>
  )
}
