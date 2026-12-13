import { useEffect, useRef } from 'react'

// Setelah validasi gagal, fokus pindah ke isian pertama yang bertanda aria-invalid (JAPRI-210 T8).
// `errors` harus objek baru tiap validasi, sehingga kirim ulang yang masih salah memindahkan fokus lagi.
export function useFocusInvalid<E extends HTMLElement = HTMLFormElement>(errors: object) {
  const ref = useRef<E>(null)
  useEffect(() => {
    if (Object.keys(errors).length === 0) return
    ref.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [errors])
  return ref
}
