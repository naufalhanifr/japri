// Saklar nyala/mati (DS "Saklar"): tombol role=switch dengan label terhubung lewat aria-labelledby.
export function Switch({ checked, disabled, labelId, onChange }: { checked: boolean; disabled?: boolean; labelId: string; onChange: (next: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-labelledby={labelId} disabled={disabled} className="switch" onClick={() => onChange(!checked)}>
      <span className="switch__thumb" aria-hidden="true" />
    </button>
  )
}
