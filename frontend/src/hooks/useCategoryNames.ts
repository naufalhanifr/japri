import { fetchCategories } from '../api/admin'
import { useResource } from './useResource'

// Booking hanya membawa category_id; nama dicari dari kategori tiap divisi. Gagal muat -> peta kosong, tabel menampilkan "-".
export function useCategoryNames(divisions: { id: number }[] | null): Map<number, string> {
  const ids = divisions?.map((d) => d.id) ?? []
  const { state } = useResource(`category-names:${ids.join(',')}`, async (signal) => {
    const map = new Map<number, string>()
    const lists = await Promise.all(ids.map((id) => fetchCategories(id, signal).catch(() => ({ items: [] }))))
    for (const list of lists) for (const c of list.items) map.set(c.id, c.name)
    return map
  })
  return state.status === 'ready' ? state.data : new Map()
}
