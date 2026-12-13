import { type FormEvent, useEffect, useRef, useState } from 'react'
import { accountRequest, ApiError } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import { calendarToday, currencies, decimalAmountFromInput, serializeExpense, type Currency } from '../expenses/expenseApi'
import {
  allowanceModeLabels, allowanceTodayPath, budgetPath, budgetsPath, planDate, planMoney, planMonth,
  type AllowanceDay, type Budget, type BudgetDraft, type BudgetPage, type RegionalPreferences,
} from './spendingPlanApi'
import './spending-plans.css'

const pageSize = 10

export function BudgetWorkspace({ visible, onEditAllowance, onBack }: {
  visible: boolean
  onEditAllowance: () => void
  onBack: () => void
}) {
  const [page, setPage] = useState(1)
  const [list, setList] = useState<BudgetPage>()
  const [allowance, setAllowance] = useState<AllowanceDay>()
  const [preferences, setPreferences] = useState<RegionalPreferences>()
  const [revision, setRevision] = useState(0)
  const [listError, setListError] = useState('')
  const [allowanceError, setAllowanceError] = useState('')
  const [preferencesError, setPreferencesError] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<Budget | 'new'>()
  const [draft, setDraft] = useState<BudgetDraft>()
  const [conflict, setConflict] = useState(false)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const heading = useRef<HTMLHeadingElement>(null)
  const reload = () => setRevision(value => value + 1)

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    const options = { method: 'GET' as const, signal: controller.signal }
    setList(undefined)
    setListError('')
    accountRequest<BudgetPage>(`${budgetsPath}?Page=${page}&PageSize=${pageSize}`, options).then(value => {
      if (controller.signal.aborted) return
      const lastPage = Math.max(1, Math.ceil(Number(value.totalCount) / Number(value.pageSize)))
      if (page > lastPage) setPage(lastPage)
      else setList(value)
    }).catch(failure => { if (!controller.signal.aborted) setListError(failureMessage(failure)) })
    return () => controller.abort()
  }, [visible, page, revision])

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    const options = { method: 'GET' as const, signal: controller.signal }
    setAllowanceError('')
    setPreferencesError('')
    accountRequest<AllowanceDay>(allowanceTodayPath, options).then(value => {
      if (!controller.signal.aborted) setAllowance(value)
    }).catch(failure => { if (!controller.signal.aborted) setAllowanceError(failureMessage(failure)) })
    accountRequest<RegionalPreferences>('/api/users/me/preferences', options).then(value => {
      if (!controller.signal.aborted) setPreferences(value)
    }).catch(failure => { if (!controller.signal.aborted) setPreferencesError(failureMessage(failure)) })
    return () => controller.abort()
  }, [visible, revision])

  useEffect(() => { if (visible && editor) heading.current?.focus() }, [visible, editor])

  async function perform(action: () => Promise<void>, onFailure?: (failure: unknown) => void) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    setNotice('')
    try { await action() }
    catch (failure) {
      setError(failure instanceof ApiError && failure.status === 404
        ? 'This budget is unavailable.'
        : failureMessage(failure, 'Check the budget details and try again.', 'A budget for this month and currency already exists, or the change conflicts with a saved budget.'))
      if (failure instanceof ApiError && [404, 409].includes(failure.status)) reload()
      onFailure?.(failure)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  function create(payload: BudgetDraft) {
    setDraft(payload)
    void perform(async () => {
      const saved = await accountRequest<Budget>(budgetsPath, { method: 'POST', body: payload, serialize: serializeExpense })
      setDraft(undefined)
      setEditor(undefined)
      setPage(1)
      reload()
      setNotice(`Budget created for ${planMonth(saved.month)}.`)
    }, failure => {
      if (failure instanceof ApiError && failure.status === 400) setDraft(undefined)
      if (failure instanceof ApiError && failure.status === 409) setConflict(true)
    })
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current || !editor) return
    if (editor === 'new' && draft) {
      if (!conflict) create(draft)
      return
    }
    const data = new FormData(event.currentTarget)
    const currency = editor === 'new' ? data.get('currency') as Currency : editor.currency
    const amount = decimalAmountFromInput(String(data.get('amount') ?? ''), currency)
    if (!amount) {
      setError('Enter a positive budget amount with up to two decimal places.')
      return
    }
    if (editor === 'new') create({ clientSubmissionId: crypto.randomUUID(), month: String(data.get('month')), currency, amount })
    else void perform(async () => {
      const saved = await accountRequest<Budget>(budgetPath(editor.id), { method: 'PUT', body: { amount }, serialize: serializeExpense })
      setEditor(saved)
      reload()
      setNotice(saved.pending ? `Change scheduled for ${planDate(saved.pending.effectiveOn)}.` : 'Budget updated.')
    })
  }

  function archive(budget: Budget) {
    if (!window.confirm(`Archive the ${planMonth(budget.month)} ${budget.currency} budget? Its spending history will remain available.`)) return
    void perform(async () => {
      await accountRequest<void>(budgetPath(budget.id), { method: 'DELETE' })
      setEditor(undefined)
      reload()
      setNotice('Budget archived.')
    })
  }

  const existing = editor && editor !== 'new' ? editor : undefined
  const totalPages = list ? Math.max(1, Math.ceil(Number(list.totalCount) / Number(list.pageSize))) : 1

  return (
    <section className="plan-workspace" hidden={!visible} aria-labelledby="budgets-title">
      <header className="plan-heading">
        <button className="auth-text-action plan-link" type="button" onClick={onBack}>‹ Back to Home</button>
        <h1 id="budgets-title">Budgets</h1>
        <p className="text-muted">Plan how much to spend</p>
        <button className="welcome-action welcome-action-primary" type="button" disabled={pending}
          onClick={() => { setError(''); setEditor('new') }}>{draft ? 'Resume budget' : '+ Create budget'}</button>
      </header>
      {error && <p className="auth-error" role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {editor && <form className="plan-card plan-editor" key={existing?.id ?? 'new'} onSubmit={submit}>
        <h2 ref={heading} tabIndex={-1}>{existing ? 'Budget details' : 'Create budget'}</h2>
        {existing && <BudgetAmounts budget={existing} />}
        {editor === 'new' && <p className="text-muted">Set a spending target for a month and currency.</p>}
        {draft && !existing && <p role="status">{conflict
          ? 'Review your budgets before starting a new submission.'
          : pending ? 'Saving budget…' : 'The save could not be confirmed. Retry the same submission to avoid creating a duplicate.'}</p>}
        {!preferences && !existing && <p className="text-muted">{preferencesError || 'Loading budget defaults…'}
          {preferencesError && <button type="button" className="auth-text-action" onClick={reload}>Retry</button>}
        </p>}
        {(preferences || existing) && !existing?.archivedOn && <fieldset className="expense-fields" disabled={pending || Boolean(draft && !existing)}>
          {!existing && <>
            <label>Month<input name="month" type="month" required defaultValue={draft?.month ?? (preferences && calendarToday(preferences.timezone).slice(0, 7))} /></label>
            <label>Currency<select name="currency" defaultValue={draft?.currency ?? preferences?.currency} required>
              {currencies.map(code => <option key={code}>{code}</option>)}
            </select></label>
          </>}
          <label>{existing ? 'New budget amount' : 'Budget amount'}<input name="amount" inputMode="decimal" required
            defaultValue={existing?.pending?.amount ?? existing?.amount ?? draft?.amount} /></label>
        </fieldset>}
        <div className="expense-actions">
          {!existing?.archivedOn && <button className="welcome-action welcome-action-primary" disabled={pending || (!preferences && !existing) || (conflict && !existing)}>
            {draft && !existing ? 'Retry same budget' : existing ? 'Schedule change' : 'Save budget'}
          </button>}
          {existing && !existing.archivedOn && <button className="auth-text-action" type="button" disabled={pending} onClick={() => archive(existing)}>Archive budget</button>}
          {conflict && !existing && <button className="auth-text-action" type="button" onClick={() => { setDraft(undefined); setConflict(false); setEditor(undefined) }}>Discard conflicting draft</button>}
          <button className="auth-text-action" type="button" disabled={pending} onClick={() => setEditor(undefined)}>Close</button>
        </div>
      </form>}
      {listError && <p className="auth-error" role="alert">{listError}{' '}<button className="auth-text-action" onClick={reload}>Retry budgets</button></p>}
      {!list && !listError && <p role="status">Loading budgets…</p>}
      {list?.items.length === 0 && <p className="plan-card text-muted">No budgets yet. Create a monthly budget when you’re ready to set a spending target.</p>}
      {list?.items.map(budget => (
        <article className="plan-card" key={budget.id}>
          <BudgetAmounts budget={budget} />
          <button className="auth-text-action plan-link" type="button" disabled={pending}
            onClick={() => void perform(async () => setEditor(await accountRequest<Budget>(budgetPath(budget.id))))}>View budget</button>
        </article>
      ))}
      {totalPages > 1 && <nav className="expense-actions" aria-label="Budget pages">
        <button className="auth-text-action" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button>
        <span>Page {page} of {totalPages}</span>
        <button className="auth-text-action" disabled={page === totalPages} onClick={() => setPage(value => value + 1)}>Next</button>
      </nav>}
      <section className="plan-card" aria-labelledby="budget-allowance-title">
        <h2 id="budget-allowance-title">Daily allowance</h2>
        {allowanceError ? <p className="auth-error" role="alert">{allowanceError}{' '}<button className="auth-text-action" onClick={reload}>Retry allowance</button></p>
          : !allowance ? <p role="status">Loading allowance…</p>
            : <>
              {allowance.dailyLimit === null ? <p className="text-muted">No daily allowance set.</p>
                : <strong className="plan-amount">{planMoney(allowance.dailyLimit, allowance.currency)}</strong>}
              <p className="text-muted">Mode: {allowanceModeLabels[allowance.mode]} · Rollover: {allowance.rolloverEnabled ? 'On' : 'Off'}</p>
            </>}
        <button className="plan-secondary" type="button" onClick={onEditAllowance}>Edit allowance</button>
      </section>
    </section>
  )
}

function BudgetAmounts({ budget }: { budget: Budget }) {
  const over = budget.remaining.startsWith('-')
  const percent = Math.max(0, Math.min(100, Number(budget.usedPercent) || 0))
  return (
    <>
      <h2>{planMonth(budget.month)} · {budget.currency}</h2>
      <strong className="plan-amount" data-over={over || undefined}>
        {planMoney(over ? budget.remaining.slice(1) : budget.remaining, budget.currency)} {over ? 'over budget' : 'remaining'}
      </strong>
      <p>{planMoney(budget.spent, budget.currency)} spent of {planMoney(budget.amount, budget.currency)}</p>
      <progress className="plan-progress" value={percent} max={100} aria-label="Budget used" />
      <p className="text-muted">{budget.archivedOn ? `Archived ${planDate(budget.archivedOn)}` : `Effective ${planDate(budget.effectiveOn)}`}</p>
      {budget.pending && <p className="plan-note">{planMoney(budget.pending.amount, budget.currency)} starts {planDate(budget.pending.effectiveOn)}.</p>}
    </>
  )
}
