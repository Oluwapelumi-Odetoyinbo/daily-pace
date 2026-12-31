import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { AlarmClock, Check, Pencil, Plus, Trash2, X } from 'lucide-react'
import { ApiError, SessionRefreshedError } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import { SkeletonBar, SkeletonSection } from '../Skeleton'
import {
  completeReminder, createReminder, deleteReminder, isValidTimezone, leadLabel, leadOptions,
  readAccountTimezone, readReminder, readRemindersPage, recurrenceLabels, reminderDateLabel,
  reminderStatus, reminderTimeLabel, todayInTimezone, updateReminder,
  type Reminder, type ReminderDraft, type ReminderRecurrence,
} from './remindersApi'
import './reminders.css'

/**
 * Batch 7 Phase 3 — personal reminders.
 *
 * List order is the server's (active first, then occurrence). Every mutation
 * renders the server response and refetches the loaded pages so ordering and
 * occurrence identity stay truthful; the inbox badge refreshes alongside.
 */

type ListState = { items: Reminder[]; page: number; hasMore: boolean; loaded: boolean }
type EditorState = { reminder: Reminder | null; draft: ReminderDraft }

const emptyList: ListState = { items: [], page: 0, hasMore: false, loaded: false }
const recurrences = Object.keys(recurrenceLabels) as ReminderRecurrence[]
const timezones = Intl.supportedValuesOf?.('timeZone')
  ?? ['Africa/Lagos', 'Europe/London', 'America/New_York', 'Asia/Dubai']
const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos'

function remindersFailure(failure: unknown) {
  if (failure instanceof ApiError && failure.status === 429) {
    return failure.retryAfter
      ? `Too many attempts. Wait ${failure.retryAfter} seconds before trying again.`
      : 'Too many attempts. Wait before trying again.'
  }
  return failureMessage(failure, 'Reminders could not be loaded.', 'Reminders could not be loaded.')
}

function statusChip(reminder: Reminder, now: number) {
  switch (reminderStatus(reminder, now)) {
    case 'completed': return 'Completed'
    case 'overdue': return 'Overdue'
    case 'due': return 'Due now'
    case 'today': return 'Today'
    case 'tomorrow': return 'Tomorrow'
    default: return null
  }
}

export function RemindersWorkspace({
  visible, refreshBadge, openRequest,
}: {
  visible: boolean
  refreshBadge: () => void
  openRequest?: { id: string; nonce: number } | null
}) {
  const [list, setList] = useState<ListState>(emptyList)
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<EditorState | null>(null)
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [accountTimezone, setAccountTimezone] = useState<string | null>(null)
  const [now, setNow] = useState(() => Date.now())

  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const listRef = useRef(list)
  listRef.current = list
  const requestSeq = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)
  const queuedRefresh = useRef(false)
  const wasVisible = useRef(false)
  const openedNonce = useRef(0)
  const rowRefs = useRef(new Map<string, HTMLLIElement>())

  const loadLoadedPages = useCallback(async () => {
    if (controllerRef.current) {
      queuedRefresh.current = true
      return
    }
    const controller = new AbortController()
    controllerRef.current = controller
    const seq = ++requestSeq.current
    if (!listRef.current.loaded) setLoading(true)
    try {
      const pages = Math.max(1, listRef.current.page)
      const results = await Promise.all(
        Array.from({ length: pages }, (_, index) =>
          readRemindersPage(index + 1, controller.signal)),
      )
      if (controller.signal.aborted || seq !== requestSeq.current) return
      const seen = new Set<string>()
      const items = results.flatMap(result => result.items)
        .filter(item => !seen.has(item.id) && seen.add(item.id))
      setList({
        items,
        page: results.length,
        hasMore: results[results.length - 1]?.hasMore ?? false,
        loaded: true,
      })
      setError('')
    } catch (failure) {
      if (controller.signal.aborted || seq !== requestSeq.current) return
      setError(remindersFailure(failure))
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (seq === requestSeq.current) setLoading(false)
      if (queuedRefresh.current) {
        queuedRefresh.current = false
        if (visibleRef.current) void loadLoadedPages()
      }
    }
  }, [])

  // Section open and focus/reconnect refreshes; last good data stays put.
  useEffect(() => {
    if (visible && !wasVisible.current) void loadLoadedPages()
    wasVisible.current = visible
  }, [visible, loadLoadedPages])

  useEffect(() => {
    if (!visible) return
    const refresh = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      void loadLoadedPages()
    }
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [visible, loadLoadedPages])

  useEffect(() => () => controllerRef.current?.abort(), [])

  // Re-derive statuses while visible so a reminder flips to "Due now" at
  // its scheduled time and to "Overdue" after the grace window, without
  // needing a refetch or remount.
  useEffect(() => {
    if (!visible) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [visible])

  // Account timezone once, for new-reminder defaults.
  useEffect(() => {
    if (!visible || accountTimezone) return
    const controller = new AbortController()
    void readAccountTimezone(controller.signal).then(timezone => {
      if (!controller.signal.aborted) setAccountTimezone(timezone ?? browserTimezone)
    })
    return () => controller.abort()
  }, [visible, accountTimezone])

  const upsert = useCallback((reminder: Reminder) => {
    setList(current => ({
      ...current,
      loaded: true,
      items: current.items.some(item => item.id === reminder.id)
        ? current.items.map(item => item.id === reminder.id ? reminder : item)
        : [reminder, ...current.items],
    }))
  }, [])

  const reveal = useCallback((id: string) => {
    setHighlightId(id)
    window.requestAnimationFrame(() => {
      rowRefs.current.get(id)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      rowRefs.current.get(id)?.focus({ preventScroll: true })
    })
  }, [])

  // Deep link /reminders/:id and personal-notification taps land on the
  // specific reminder, highlighted; a missing one falls back to the list.
  useEffect(() => {
    if (!openRequest || openRequest.nonce === openedNonce.current) return
    openedNonce.current = openRequest.nonce
    const controller = new AbortController()
    void (async () => {
      const known = listRef.current.items.find(item => item.id === openRequest.id)
      try {
        const reminder = known ?? await readReminder(openRequest.id, controller.signal)
        if (controller.signal.aborted) return
        upsert(reminder)
        reveal(reminder.id)
        void loadLoadedPages()
      } catch (failure) {
        if (controller.signal.aborted) return
        setNotice(failure instanceof ApiError && failure.status === 404
          ? 'That reminder isn’t available any more.'
          : 'That reminder could not be opened. Try again.')
        void loadLoadedPages()
      }
    })()
    return () => controller.abort()
  }, [openRequest, upsert, reveal, loadLoadedPages])

  if (!visible) return null

  const defaultTimezone = accountTimezone ?? browserTimezone

  function openCreate() {
    setNotice('')
    setEditor({
      reminder: null,
      draft: {
        title: '',
        date: todayInTimezone(defaultTimezone),
        time: '09:00',
        timezone: defaultTimezone,
        recurrence: 'once',
        leadMinutes: 30,
      },
    })
  }

  function openEdit(reminder: Reminder) {
    setNotice('')
    setEditor({
      reminder,
      draft: {
        title: reminder.title,
        date: reminder.date,
        time: reminder.time,
        timezone: reminder.timezone,
        recurrence: reminder.recurrence,
        leadMinutes: reminder.leadMinutes,
      },
    })
  }

  async function loadMore() {
    if (loadingMore || !list.hasMore) return
    setLoadingMore(true)
    try {
      const result = await readRemindersPage(list.page + 1)
      setList(current => {
        const seen = new Set(current.items.map(item => item.id))
        return {
          ...current,
          items: [...current.items, ...result.items.filter(item => !seen.has(item.id))],
          page: result.page,
          hasMore: result.hasMore,
        }
      })
      setError('')
    } catch (failure) {
      setError(remindersFailure(failure))
    } finally {
      setLoadingMore(false)
    }
  }

  async function afterMutation(message: string) {
    setNotice(message)
    refreshBadge()
    await loadLoadedPages()
  }

  async function complete(reminder: Reminder) {
    if (busyId) return
    setBusyId(reminder.id)
    setNotice('')
    try {
      const updated = await completeReminder(reminder)
      upsert(updated)
      await afterMutation(updated.completedAt
        ? `“${updated.title}” completed.`
        : `Done. Next: ${reminderDateLabel(updated.occurrence)} at ${reminderTimeLabel(updated.time)}.`)
      reveal(updated.id)
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        // Stale occurrence: refetch and let the user confirm the new one.
        try {
          const fresh = await readReminder(reminder.id)
          upsert(fresh)
          reveal(fresh.id)
          setNotice(`This reminder moved to ${reminderDateLabel(fresh.occurrence)} at `
            + `${reminderTimeLabel(fresh.time)}. Tap Complete again if that’s right.`)
        } catch {
          setNotice('This reminder changed. Refresh and try again.')
          void loadLoadedPages()
        }
      } else if (failure instanceof ApiError && failure.status === 404) {
        setList(current => ({
          ...current,
          items: current.items.filter(item => item.id !== reminder.id),
        }))
        setNotice('That reminder isn’t available any more.')
        refreshBadge()
        void loadLoadedPages()
      } else {
        setNotice(remindersFailure(failure))
      }
    } finally {
      setBusyId(null)
    }
  }

  async function remove(reminder: Reminder) {
    if (busyId) return
    setBusyId(reminder.id)
    setNotice('')
    try {
      await deleteReminder(reminder.id)
      setList(current => ({
        ...current,
        items: current.items.filter(item => item.id !== reminder.id),
      }))
      setConfirmDeleteId(null)
      await afterMutation(`“${reminder.title}” deleted.`)
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 404) {
        setList(current => ({
          ...current,
          items: current.items.filter(item => item.id !== reminder.id),
        }))
        setConfirmDeleteId(null)
        setNotice('That reminder isn’t available any more.')
        refreshBadge()
        void loadLoadedPages()
      } else {
        setNotice(remindersFailure(failure))
      }
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section className="reminders-workspace" aria-label="Reminders">
      {list.loaded && list.items.length > 0 && (
        <div className="reminders-toolbar">
          <p>{list.items.length} reminder{list.items.length === 1 ? '' : 's'}</p>
          <button type="button" className="reminders-new" onClick={openCreate}>
            <Plus size={17} aria-hidden="true" /> New reminder
          </button>
        </div>
      )}

      {notice && <p className="reminders-notice" role="status">{notice}</p>}
      {error && (
        <p className="auth-error" role="alert">
          {error}{' '}
          <button type="button" className="auth-text-action" onClick={() => void loadLoadedPages()}>
            Retry
          </button>
        </p>
      )}

      {loading && !list.loaded ? (
        <SkeletonSection label="Loading reminders…" className="reminders-skeleton">
          {[0, 1, 2].map(key => (
            <div key={key} className="reminders-skeleton-row">
              <SkeletonBar width="2.75rem" height="2.75rem" radius="50%" />
              <div>
                <SkeletonBar width="50%" height=".95rem" radius=".4rem" />
                <SkeletonBar width="75%" height=".75rem" style={{ marginTop: '.4rem' }} />
              </div>
            </div>
          ))}
        </SkeletonSection>
      ) : list.items.length === 0 && list.loaded ? (
        <div className="reminders-empty">
          <span className="reminders-icon" aria-hidden="true"><AlarmClock size={22} /></span>
          <p><strong>No reminders yet.</strong></p>
          <p>Set one for rent, bills, or anything you don’t want to miss.</p>
          <button type="button" className="reminders-new" onClick={openCreate}>
            <Plus size={17} aria-hidden="true" /> Create reminder
          </button>
        </div>
      ) : (
        <>
          <ul className="reminders-list">
            {list.items.map(reminder => {
              const status = reminderStatus(reminder, now)
              const chip = statusChip(reminder, now)
              const busy = busyId === reminder.id
              const locked = busyId !== null
              return (
                <li key={reminder.id} tabIndex={-1}
                  ref={element => {
                    if (element) rowRefs.current.set(reminder.id, element)
                    else rowRefs.current.delete(reminder.id)
                  }}
                  className="reminder-row"
                  data-status={status}
                  data-highlighted={highlightId === reminder.id || undefined}>
                  <span className="reminders-icon" aria-hidden="true"><AlarmClock size={20} /></span>
                  <div className="reminder-copy">
                    <strong>{reminder.title}</strong>
                    <span>
                      {reminderDateLabel(reminder.occurrence)} · {reminderTimeLabel(reminder.time)}
                      {reminder.timezone !== defaultTimezone && <> · {reminder.timezone.replaceAll('_', ' ')}</>}
                    </span>
                    <span className="reminder-meta">
                      {recurrenceLabels[reminder.recurrence]} · {leadLabel(reminder.leadMinutes)}
                    </span>
                  </div>
                  {chip && <span className="reminder-chip" data-status={status}>{chip}</span>}
                  <div className="reminder-actions">
                    {!reminder.completedAt && (
                      <button type="button" className="reminder-complete" disabled={locked}
                        onClick={() => void complete(reminder)}>
                        <Check size={16} aria-hidden="true" /> {busy ? 'Saving…' : 'Complete'}
                      </button>
                    )}
                    <button type="button" className="reminder-icon-action" disabled={locked}
                      aria-label={`Edit ${reminder.title}`} onClick={() => openEdit(reminder)}>
                      <Pencil size={16} aria-hidden="true" />
                    </button>
                    {confirmDeleteId === reminder.id ? (
                      <>
                        <button type="button" className="reminder-delete-confirm" disabled={locked}
                          onClick={() => void remove(reminder)}>
                          {busy ? 'Deleting…' : 'Delete?'}
                        </button>
                        <button type="button" className="reminder-icon-action" disabled={locked}
                          aria-label="Keep reminder" onClick={() => setConfirmDeleteId(null)}>
                          <X size={16} aria-hidden="true" />
                        </button>
                      </>
                    ) : (
                      <button type="button" className="reminder-icon-action" disabled={locked}
                        aria-label={`Delete ${reminder.title}`}
                        onClick={() => setConfirmDeleteId(reminder.id)}>
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          {list.hasMore && (
            <button type="button" className="reminders-load-more" disabled={loadingMore}
              onClick={() => void loadMore()}>
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          )}
        </>
      )}

      {editor && (
        <ReminderEditor
          key={editor.reminder?.id ?? 'new'}
          editor={editor}
          onClose={() => setEditor(null)}
          onSaved={async (saved, created) => {
            upsert(saved)
            setEditor(null)
            await afterMutation(created
              ? `Reminder set for ${reminderDateLabel(saved.occurrence)} at ${reminderTimeLabel(saved.time)}.`
              : 'Reminder updated.')
            reveal(saved.id)
          }}
        />
      )}
    </section>
  )
}

function ReminderEditor({ editor, onClose, onSaved }: {
  editor: EditorState
  onClose: () => void
  onSaved: (saved: Reminder, created: boolean) => Promise<void>
}) {
  const [draft, setDraft] = useState(editor.draft)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [formError, setFormError] = useState('')
  const [saving, setSaving] = useState(false)
  const [needsReconcile, setNeedsReconcile] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  const editing = editor.reminder

  useEffect(() => {
    const element = dialog.current
    if (element && !element.open) element.showModal()
  }, [])

  function change<K extends keyof ReminderDraft>(key: K, value: ReminderDraft[K]) {
    setDraft(current => ({ ...current, [key]: value }))
    setFieldErrors(current => ({ ...current, [key]: '' }))
  }

  function validate(): boolean {
    const errors: Record<string, string> = {}
    const title = draft.title.trim()
    if (!title) errors.title = 'Give the reminder a title.'
    else if (title.length > 160) errors.title = 'Keep the title to 160 characters or fewer.'
    const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(draft.date)
    const parsed = dateMatch ? new Date(`${draft.date}T12:00:00Z`) : null
    if (!dateMatch || !parsed || !Number.isFinite(parsed.getTime())
      || parsed.toISOString().slice(0, 10) !== draft.date
      || Number(dateMatch[1]) < 1000 || Number(dateMatch[1]) > 9998) {
      errors.date = 'Choose a valid date.'
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(draft.time)) errors.time = 'Choose a valid time.'
    if (!draft.timezone.trim() || !isValidTimezone(draft.timezone.trim())) {
      errors.timezone = 'Choose a valid timezone.'
    }
    if (!Number.isInteger(draft.leadMinutes) || draft.leadMinutes < 1 || draft.leadMinutes > 720) {
      errors.leadMinutes = 'Choose a lead time up to 12 hours.'
    }
    setFieldErrors(errors)
    return Object.keys(errors).length === 0
  }

  function applyServerErrors(failure: unknown) {
    if (failure instanceof ApiError && failure.status === 400) {
      const mapped: Record<string, string> = {}
      for (const [field, messages] of Object.entries(failure.fields)) {
        const key = field.toLowerCase()
        const target = key === 'leadminutes' ? 'leadMinutes' : key
        if (['title', 'date', 'time', 'timezone', 'recurrence', 'leadMinutes'].includes(target)) {
          mapped[target] = messages.join(' ')
        }
      }
      if (Object.keys(mapped).length) {
        setFieldErrors(mapped)
        setFormError('Check the highlighted fields.')
        return
      }
    }
    setFormError(failureMessage(
      failure,
      'Check the reminder details and try again.',
      'That reminder changed. Close and reopen it, then try again.',
    ))
  }

  /** After an ambiguous create, look for the reminder before any retry. */
  async function reconcile(body: ReminderDraft): Promise<Reminder | null> {
    for (let page = 1; page <= 10; page += 1) {
      const result = await readRemindersPage(page, undefined, 100)
      const found = result.items.find(item =>
        item.title === body.title && item.date === body.date && item.time === body.time
        && item.timezone === body.timezone && item.recurrence === body.recurrence
        && item.leadMinutes === body.leadMinutes)
      if (found) return found
      if (!result.hasMore || !result.items.length) return null
    }
    return null
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving || !validate()) return
    const body: ReminderDraft = { ...draft, title: draft.title.trim(), timezone: draft.timezone.trim() }
    setSaving(true)
    setFormError('')
    try {
      if (!editing && needsReconcile) {
        const existing = await reconcile(body)
        if (existing) {
          await onSaved(existing, true)
          return
        }
        setNeedsReconcile(false)
      }
      const saved = editing
        ? await updateReminder(editing.id, body)
        : await createReminder(body)
      await onSaved(saved, !editing)
    } catch (failure) {
      // Only network failures and 5xx leave a create ambiguous; 4xx (incl.
      // 429) and a refreshed session mean the write was rejected, not lost.
      const ambiguousCreate = !editing
        && !(failure instanceof SessionRefreshedError)
        && (!(failure instanceof ApiError) || failure.status >= 500)
      if (ambiguousCreate) {
        // The POST may have landed; reconcile against the list before
        // offering a retry so we never create a duplicate.
        try {
          const existing = await reconcile(body)
          if (existing) {
            await onSaved(existing, true)
            return
          }
          setFormError('That didn’t save. Check the details and try again.')
        } catch {
          setNeedsReconcile(true)
          setFormError('We couldn’t confirm whether that saved. '
            + 'Tap “Check and retry” and we’ll look before creating anything new.')
        }
      } else if (editing && failure instanceof ApiError && failure.status === 404) {
        setFormError('That reminder isn’t available any more. Close this and refresh the list.')
      } else {
        applyServerErrors(failure)
      }
    } finally {
      setSaving(false)
    }
  }

  const leadChoices = leadOptions.includes(draft.leadMinutes)
    ? leadOptions
    : [...leadOptions, draft.leadMinutes].sort((a, b) => a - b)

  return (
    <dialog className="reminder-dialog" ref={dialog} aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault()
        if (!saving) onClose()
      }}>
      <form className="reminder-form" onSubmit={submit} noValidate>
        <div className="reminder-form-head">
          <h2 id={titleId}>{editing ? 'Edit reminder' : 'New reminder'}</h2>
          <button type="button" className="reminder-icon-action" aria-label="Close"
            disabled={saving} onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <label className="reminder-field">
          <span>Title</span>
          <input value={draft.title} maxLength={160} autoFocus
            placeholder="e.g. Pay rent"
            aria-invalid={Boolean(fieldErrors.title) || undefined}
            onChange={event => change('title', event.target.value)} />
          {fieldErrors.title && <span className="reminder-field-error" role="alert">{fieldErrors.title}</span>}
        </label>

        <div className="reminder-field-row">
          <label className="reminder-field">
            <span>{editing && editing.recurrence !== 'once' ? 'Start date' : 'Date'}</span>
            <input type="date" value={draft.date}
              aria-invalid={Boolean(fieldErrors.date) || undefined}
              onChange={event => change('date', event.target.value)} />
            {fieldErrors.date && <span className="reminder-field-error" role="alert">{fieldErrors.date}</span>}
          </label>
          <label className="reminder-field">
            <span>Time</span>
            <input type="time" value={draft.time}
              aria-invalid={Boolean(fieldErrors.time) || undefined}
              onChange={event => change('time', event.target.value)} />
            {fieldErrors.time && <span className="reminder-field-error" role="alert">{fieldErrors.time}</span>}
          </label>
        </div>
        {editing && editing.recurrence !== 'once' && (
          <p className="reminder-form-note">
            Next due {reminderDateLabel(editing.occurrence)}. Changing the start date or
            repeat resets the schedule.
          </p>
        )}

        <div className="reminder-field">
          <span id={`${titleId}-recurrence`}>Repeat</span>
          <div className="reminder-segments" role="radiogroup" aria-labelledby={`${titleId}-recurrence`}>
            {recurrences.map(value => (
              <label key={value} className="reminder-segment">
                <input type="radio" name="recurrence" value={value}
                  checked={draft.recurrence === value}
                  onChange={() => change('recurrence', value)} />
                <span>{recurrenceLabels[value]}</span>
              </label>
            ))}
          </div>
          {fieldErrors.recurrence
            && <span className="reminder-field-error" role="alert">{fieldErrors.recurrence}</span>}
        </div>

        <div className="reminder-field-row">
          <label className="reminder-field">
            <span>Remind me</span>
            <select value={draft.leadMinutes}
              aria-invalid={Boolean(fieldErrors.leadMinutes) || undefined}
              onChange={event => change('leadMinutes', Number(event.target.value))}>
              {leadChoices.map(minutes => (
                <option key={minutes} value={minutes}>{leadLabel(minutes)}</option>
              ))}
            </select>
            {fieldErrors.leadMinutes
              && <span className="reminder-field-error" role="alert">{fieldErrors.leadMinutes}</span>}
          </label>
          <label className="reminder-field">
            <span>Timezone</span>
            <input value={draft.timezone} list={`${titleId}-timezones`}
              aria-invalid={Boolean(fieldErrors.timezone) || undefined}
              onChange={event => change('timezone', event.target.value)} />
            <datalist id={`${titleId}-timezones`}>
              {[...new Set([draft.timezone, ...timezones])].map(zone => (
                <option key={zone} value={zone}>{zone.replaceAll('_', ' ').replaceAll('/', ' / ')}</option>
              ))}
            </datalist>
            {fieldErrors.timezone
              && <span className="reminder-field-error" role="alert">{fieldErrors.timezone}</span>}
          </label>
        </div>

        {formError && <p className="auth-error" role="alert">{formError}</p>}

        <div className="reminder-form-actions">
          <button type="button" className="auth-text-action" disabled={saving} onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="reminder-save" disabled={saving}>
            {saving ? 'Saving…' : needsReconcile ? 'Check and retry' : editing ? 'Save changes' : 'Create reminder'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
