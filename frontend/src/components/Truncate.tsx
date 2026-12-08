import { useLayoutEffect, useRef, useState } from 'react'

// Teks tabel yang dipotong "…" (PRD 19 U2). Bila terpotong, teks penuh muncul saat hover, fokus keyboard, atau ketuk.
export function Truncate({ text }: { text: string }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [cut, setCut] = useState(false)
  const [tip, setTip] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => setCut(element.scrollWidth > element.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [text])

  const show = () => {
    const rect = ref.current?.getBoundingClientRect()
    if (cut && rect) setTip({ left: Math.min(rect.left, Math.max(8, window.innerWidth - 328)), top: rect.top - 4 })
  }
  const hide = () => setTip(null)

  return (
    <>
      <span ref={ref} className="cell-text" tabIndex={cut ? 0 : undefined} onPointerEnter={show} onPointerLeave={hide} onFocus={show} onBlur={hide} onClick={show}
        onKeyDown={(event) => { if (event.key === 'Escape') hide() }}>
        {text}
      </span>
      {tip && <span role="tooltip" className="cell-tip" style={tip}>{text}</span>}
    </>
  )
}
