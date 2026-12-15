import { SlidersHorizontal } from 'lucide-react'
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import './filter-dialog.css'

export function FilterDialog({ title, children, appliedCount, onApply, onClear, triggerLabel = 'Open filter' }: {
  title: string
  children: ReactNode
  appliedCount?: number
  onApply: (values: FormData) => string | void
  onClear?: () => void
  triggerLabel?: string
}) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()

  useEffect(() => {
    if (open && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [open])

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const issue = onApply(new FormData(event.currentTarget))
    if (issue) setError(issue)
    else dialog.current?.close()
  }

  return (
    <>
      <button className="filter-trigger" type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <SlidersHorizontal size={17} aria-hidden="true" />{triggerLabel}
        {!!appliedCount && <span className="filter-count" aria-label={`${appliedCount} filters applied`}>{appliedCount}</span>}
      </button>
      <dialog className="filter-dialog" ref={dialog} aria-labelledby={id} onClose={() => { setOpen(false); setError('') }}>
        {open && <form onSubmit={apply} onChange={() => { if (error) setError('') }}>
          <h2 id={id}>{title}</h2>
          {children}
          {error && <p className="auth-error" role="alert">{error}</p>}
          <div className="filter-actions">
            {onClear && !!appliedCount && <button className="auth-text-action" type="button" onClick={() => {
              onClear()
              dialog.current?.close()
            }}>Clear filters</button>}
            <button className="auth-text-action" type="button" onClick={() => dialog.current?.close()}>Cancel</button>
            <button className="welcome-action welcome-action-primary" type="submit">Apply</button>
          </div>
        </form>}
      </dialog>
    </>
  )
}
