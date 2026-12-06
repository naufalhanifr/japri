import type { AdminDriver } from '../api/types'

export interface DriverFormValues {
  name: string
  command_alias: string
  phone: string
  vehicle_type: string
  vehicle_plate: string
}

export type DriverFormErrors = Partial<Record<keyof DriverFormValues, string>>

const ALIAS = /^[a-z0-9_]{1,32}$/

// Sama dengan aturan server (03 API bagian 4): spasi dan "-" dibuang, lalu +?[0-9]{8,15}.
export const phoneValid = (phone: string) => /^\+?[0-9]{8,15}$/.test(phone.replace(/[\s-]/g, ''))

const RESERVED = ['oke', 'selesai', 'start', 'help']

// Meniru _alias_from_name di backend/app/drivers.py, supaya kode yang tampil sama dengan yang tersimpan.
export function aliasFromName(name: string, taken: string[] = []): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 24) || 'driver'
  const used = new Set([...RESERVED, ...taken])
  let alias = base
  for (let n = 2; used.has(alias); n++) alias = `${base}${n}`
  return alias
}

// Sama dengan pembanding server: UPPER(TRIM(plat)).
const plateKey = (plate: string) => plate.trim().toUpperCase()

export function duplicatePlateOwner(plate: string, drivers: AdminDriver[], selfId: number | null): AdminDriver | null {
  const key = plateKey(plate)
  if (!key) return null
  return drivers.find((d) => d.id !== selfId && plateKey(d.vehicle_plate) === key) ?? null
}

// Nomor tidak dikembalikan server, jadi saat mengubah driver nomor boleh kosong (tidak diubah).
export function validateDriver(values: DriverFormValues, editing = false): DriverFormErrors {
  const errors: DriverFormErrors = {}
  if (!values.name.trim()) errors.name = 'Nama driver wajib diisi.'
  if (values.command_alias && !ALIAS.test(values.command_alias)) {
    errors.command_alias = 'Kode hanya boleh berisi huruf kecil, angka, dan garis bawah.'
  }
  if (!values.phone.trim()) {
    if (!editing) errors.phone = 'Nomor kontak wajib diisi.'
  } else if (!phoneValid(values.phone)) errors.phone = 'Nomor kontak tidak valid.'
  if (!values.vehicle_type.trim()) errors.vehicle_type = 'Jenis kendaraan wajib diisi.'
  if (!values.vehicle_plate.trim()) errors.vehicle_plate = 'Plat nomor wajib diisi.'
  return errors
}

// Galat 422 dari server yang punya tempat di isian. Selain ini tampil sebagai banner gagal simpan.
export function serverFieldError(code: string | null, alias: string): DriverFormErrors | null {
  if (code === 'alias_taken') return { command_alias: `Kode /${alias} sudah dipakai driver lain. Pilih kode lain.` }
  if (code === 'alias_invalid') return { command_alias: `Kode /${alias} tidak bisa dipakai. Pilih kode lain.` }
  if (code === 'phone_invalid') return { phone: 'Nomor kontak tidak valid.' }
  return null
}

export function changedFields(values: DriverFormValues, driver: AdminDriver): Partial<DriverFormValues> {
  const changes: Partial<DriverFormValues> = {}
  for (const key of Object.keys(values) as (keyof DriverFormValues)[]) {
    const next = values[key].trim()
    // Nomor lama tidak diketahui FE: hanya dikirim bila diisi.
    const same = key === 'phone' ? next === '' : next === driver[key]
    if (!same) changes[key] = next
  }
  return changes
}
