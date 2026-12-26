import { useId, useState, type FormEvent } from 'react'
import { fetchAdminProfile, updateAdminProfile } from '../api/account'
import { ApiError } from '../api/client'
import type { AdminProfile } from '../api/types'
import { useResource } from '../hooks/useResource'
import { Banner } from './Banner'
import { Button } from './Button'
import { Field, FieldError } from './Fields'
import { useToast } from './Toast'

// Profil Admin (PRD 19.1 U20): Link Telegram dan penanda kontak Grab Bisnis. Server menjaga hanya satu kontak.
export function GrabContactForm() {
  const profile = useResource('admin-profile', fetchAdminProfile)
  if (profile.state.status === 'loading') return <p className="field__hint" aria-busy="true">Memuat kontak...</p>
  if (profile.state.status === 'error') return <Banner tone="danger" title="Kontak Belum Bisa Dimuat" action={<Button onClick={profile.reload}>Coba Lagi</Button>}>Coba lagi sebentar lagi.</Banner>
  return <ContactFields profile={profile.state.data} />
}

function ContactFields({ profile }: { profile: AdminProfile }) {
  const toast = useToast()
  const id = useId()
  const [link, setLink] = useState(profile.telegram_link ?? '')
  const [contact, setContact] = useState(profile.is_grab_contact === true)
  const [error, setError] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    setFailed(false)
    toast.clear()
    setBusy(true)
    try {
      const saved = await updateAdminProfile({ telegram_link: link.trim(), is_grab_contact: contact })
      setLink(saved.telegram_link ?? '')
      setContact(saved.is_grab_contact === true)
      toast('Kontak disimpan')
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 422) setError(caught.message)
      else setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="profile-form" onSubmit={submit} noValidate>
      {failed && <Banner tone="danger" title="Kontak Belum Tersimpan">Kontak belum tersimpan. Coba lagi.</Banner>}
      <Field label="Link Telegram" htmlFor={`${id}-link`}>
        <input id={`${id}-link`} className="field__input" value={link} maxLength={100} autoComplete="off" placeholder="https://t.me/username"
          aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : `${id}-hint`} onChange={(e) => setLink(e.target.value)} />
        {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : <p id={`${id}-hint`} className="field__hint">Username, @username, atau tautan t.me. Kosongkan untuk menghapus.</p>}
      </Field>
      <label className="check-row">
        <input type="checkbox" checked={contact} onChange={(e) => setContact(e.target.checked)} />
        Jadikan kontak Grab Bisnis
      </label>
      <p className="field__hint">Hanya satu admin yang menjadi kontak. Nama Anda tampil saat semua driver sedang jalan.</p>
      <Button type="submit" variant="primary" disabled={busy} aria-busy={busy}>Simpan Kontak</Button>
    </form>
  )
}
