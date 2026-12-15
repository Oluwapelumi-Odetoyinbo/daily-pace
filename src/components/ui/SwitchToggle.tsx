export function SwitchToggle({ checked, disabled, onChange, label }: {
  checked: boolean
  disabled?: boolean
  label: string
  onChange: (checked: boolean) => void
}) {
  return (
    <button className="pace-switch" type="button" role="switch" aria-label={label} aria-checked={checked}
      disabled={disabled} onClick={() => onChange(!checked)}>
      <span className="pace-switch-track" data-on={checked || undefined} aria-hidden="true">
        <span className="pace-switch-thumb" />
      </span>
    </button>
  )
}