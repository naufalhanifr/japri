export interface PopupPlacement {
  flip: boolean
  // Tinggi maksimum daftar (px) sesuai ruang yang terlihat.
  room: number
}

const GAP = 4
const MARGIN = 8
const MIN_ROOM = 72

// Dropdown membuka ke bawah; bila ruang di bawah tidak cukup untuk isinya dan di atas lebih lega, membuka ke atas.
// `viewportTop` dan `viewportBottom` dari visualViewport agar keyboard layar ikut diperhitungkan.
export function placePopup(rect: { top: number; bottom: number }, viewportTop: number, viewportBottom: number, need: number): PopupPlacement {
  const below = Math.floor(viewportBottom - rect.bottom - GAP - MARGIN)
  const above = Math.floor(rect.top - viewportTop - GAP - MARGIN)
  const flip = below < need && above > below
  return { flip, room: Math.max(MIN_ROOM, flip ? above : below) }
}
