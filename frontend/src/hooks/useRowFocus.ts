import { useEffect, useRef, type FocusEvent } from 'react'

// Aksi di tabel (mis. Tandai Selesai) bisa menghapus tombol pemicunya saat daftar dimuat ulang, dan fokus jatuh ke body.
// Dipanggil di halaman, bukan di tabel: tabel tidak dirender saat daftar kosong. Hook ini mengingat baris terakhir yang difokus, lalu mengembalikan fokus ke tombol Detail baris itu, atau ke judul tabel bila barisnya hilang.
export function useRowFocus(rows: unknown) {
  const lastKey = useRef<string | null>(null)
  const wrap = useRef<HTMLElement>(null)

  useEffect(() => {
    const active = document.activeElement
    if (lastKey.current === null || (active && active !== document.body)) return
    const row = [...(wrap.current?.querySelectorAll<HTMLElement>('tr[data-row-key]') ?? [])].find((r) => r.dataset.rowKey === lastKey.current)
    const target = row?.querySelector<HTMLElement>('button[aria-label^="Detail pesanan"]') ?? document.getElementById('results-title')
    if (target && !target.matches('button')) target.tabIndex = -1
    target?.focus()
    lastKey.current = null
  }, [rows])

  return {
    ref: wrap,
    onFocusCapture: (event: FocusEvent<HTMLElement>) => {
      const key = (event.target as HTMLElement).closest<HTMLElement>('tr[data-row-key]')?.dataset.rowKey
      if (key) lastKey.current = key
    },
  }
}
