// Safari menutup <dialog> pada Escape walau keydown sudah di-preventDefault. Dropdown yang menutup diri karena Escape
// menandai di sini; Popup mengabaikan event cancel yang menyusul (JAPRI-210 T9).
let markedAt = -Infinity
const WINDOW_MS = 150

export const markEscapeHandled = () => { markedAt = performance.now() }
export const escapeHandled = () => performance.now() - markedAt < WINDOW_MS
