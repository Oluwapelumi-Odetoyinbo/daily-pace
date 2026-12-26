import { type FormEvent, type MouseEvent, useEffect, useId, useRef, useState } from 'react'
import { ArrowRight, Calendar, Layers, Pencil, Plus, RefreshCw, Wallet } from 'lucide-react'
import { accountRequest, ApiError } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import { currencies, decimalAmountFromInput, serializeExpense, type Currency } from '../expenses/expenseApi'
import {
  allowanceModeLabels, allowanceTodayPath, budgetPath, budgetsPath, fundedBudgetsPath, planDate, planMoney, planMonth, readCurrentBudget,
  type AllowanceDay, type Budget, type BudgetDraft, type BudgetPage, type RegionalPreferences,
} from './spendingPlanApi'
import { usePlanDate } from './usePlanDate'
import { AllowanceEditor } from './AllowanceEditor'
import { FundingPicker, exceedsFunding } from '../expenses/FundingPicker'
import { subtractMoney, type FundingOption } from '../expenses/fundingApi'
import { SkeletonBar, SkeletonSection } from '../Skeleton'
import './spending-plans.css'

const pageSize = 10

export function BudgetWorkspace({ visible, allowanceVisible, financeRevision, onPlanChange, onEditAllowance, onOpenBudgets, onOpenIncome }: {
  visible: boolean
  allowanceVisible: boolean
  financeRevision: number
  onPlanChange: () => void
  onEditAllowance: () => void
  onOpenBudgets: () => void
  onOpenIncome?: () => void
}) {
  const [page, setPage] = useState(1)
  const [list, setList] = useState<BudgetPage>()
  const [currentBudget, setCurrentBudget] = useState<Budget | null>()
  const [currentError, setCurrentError] = useState('')
  const [allowance, setAllowance] = useState<AllowanceDay>()
  const [preferences, setPreferences] = useState<RegionalPreferences>()
  const [revision, setRevision] = useState(0)
  const [listError, setListError] = useState('')
  const [allowanceError, setAllowanceError] = useState('')
  const [preferencesError, setPreferencesError] = useState('')
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})
  const [notice, setNotice] = useState('')
  const [editor, setEditor] = useState<Budget | 'new'>()
  const [draft, setDraft] = useState<BudgetDraft>()
  const [funding, setFunding] = useState<FundingOption | null>(null)
  const [draftAmount, setDraftAmount] = useState('')
  const [draftMonth, setDraftMonth] = useState<string>()
  const [draftCurrency, setDraftCurrency] = useState<Currency>()
  const [conflict, setConflict] = useState(false)
  const [pending, setPending] = useState(false)
  const busy = useRef(false)
  const detailReadScope = useRef('')
  const heading = useRef<HTMLHeadingElement>(null)
  const createDialog = useRef<HTMLDialogElement>(null)
  const editorTrigger = useRef<HTMLButtonElement>(null)
  const editorTitleId = useId()
  const reload = () => setRevision(value => value + 1)
  const needsPreferences = visible || allowanceVisible
  const localDate = usePlanDate(visible, preferences?.timezone)
  const preferredCurrency = preferences?.currency
  const createCurrency = draft?.currency ?? draftCurrency ?? preferredCurrency
  const createMonth = draft?.month ?? draftMonth ?? localDate?.slice(0, 7)
  const budgetStart = createMonth ? `${createMonth}-01` : ''
  const fundingDate = budgetStart && localDate && budgetStart < localDate ? localDate : budgetStart
  const editorBudgetId = editor && editor !== 'new' ? editor.id : undefined
  const readScope = `${localDate ?? ''}:${financeRevision}`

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
  }, [visible, page, revision, financeRevision, localDate])

  useEffect(() => {
    if (!visible || !localDate || !preferredCurrency) return
    const controller = new AbortController()
    setCurrentBudget(undefined)
    setCurrentError('')
    readCurrentBudget(localDate, preferredCurrency, controller.signal).then(value => {
      if (!controller.signal.aborted) setCurrentBudget(value)
    }).catch(failure => { if (!controller.signal.aborted) setCurrentError(failureMessage(failure)) })
    return () => controller.abort()
  }, [visible, localDate, preferredCurrency, revision, financeRevision])

  useEffect(() => {
    if (!needsPreferences) return
    const controller = new AbortController()
    const options = { method: 'GET' as const, signal: controller.signal }
    setPreferencesError('')
    accountRequest<RegionalPreferences>('/api/users/me/preferences', options).then(value => {
      if (!controller.signal.aborted) setPreferences(value)
    }).catch(failure => { if (!controller.signal.aborted) setPreferencesError(failureMessage(failure)) })
    return () => controller.abort()
  }, [needsPreferences, revision, financeRevision])

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    setAllowanceError('')
    accountRequest<AllowanceDay>(allowanceTodayPath, { method: 'GET', signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setAllowance(value)
    }).catch(failure => { if (!controller.signal.aborted) setAllowanceError(failureMessage(failure)) })
    return () => controller.abort()
  }, [visible, localDate, revision, financeRevision])

  useEffect(() => {
    if (!visible || !editorBudgetId || detailReadScope.current === readScope) return
    const controller = new AbortController()
    accountRequest<Budget>(budgetPath(editorBudgetId), { method: 'GET', signal: controller.signal }).then(value => {
      if (controller.signal.aborted || busy.current) return
      detailReadScope.current = readScope
      setEditor(current => current && current !== 'new' && current.id === value.id ? value : current)
    }).catch(() => { /* Keep the open details if a background refresh fails. */ })
    return () => controller.abort()
  }, [visible, editorBudgetId, readScope])

  useEffect(() => {
    const dialog = createDialog.current
    if (!dialog) return
    if (visible && editor) {
      if (!dialog.open) {
        dialog.showModal()
        heading.current?.focus()
      }
    } else if (dialog.open) dialog.close()
  }, [visible, editor, editorBudgetId])

  async function perform(action: () => Promise<void>, onFailure?: (failure: unknown) => void) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    setFieldErrors({})
    setNotice('')
    try { await action() }
    catch (failure) {
      if (failure instanceof ApiError && failure.status === 400) {
        setFieldErrors(Object.fromEntries(Object.entries(failure.fields).map(([name, messages]) => [name.toLowerCase(), messages])))
      }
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
      const saved = await accountRequest<Budget>(fundedBudgetsPath, { method: 'POST', body: payload, serialize: serializeExpense })
      setDraft(undefined)
      setEditor(undefined)
      setPage(1)
      reload()
      setNotice(`Budget created for ${planMonth(saved.month)}.`)
      onPlanChange()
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
      setFieldErrors({ amount: ['Enter a positive budget amount with up to two decimal places.'] })
      return
    }
    if (editor === 'new') {
      const name = String(data.get('name') ?? '').trim()
      if (!name) { setFieldErrors({ name: ['Enter a budget name.'] }); return }
      if (!funding?.source || funding.currency !== currency || (funding.effectiveOn && funding.effectiveOn > fundingDate)) {
        setFieldErrors({ fundingsource: ['Choose an eligible funding source for this currency and period.'] })
        return
      }
      if (exceedsFunding(amount, funding.available)) {
        setFieldErrors({ amount: ['The budget amount exceeds the unallocated funds shown for this source.'] })
        return
      }
      create({ clientSubmissionId: crypto.randomUUID(), month: String(data.get('month')), currency, amount, name, fundingSource: funding.source })
    } else void perform(async () => {
      const saved = await accountRequest<Budget>(budgetPath(editor.id), { method: 'PUT', body: { amount }, serialize: serializeExpense })
      setEditor(saved)
      reload()
      setNotice(saved.pending ? `Change scheduled for ${planDate(saved.pending.effectiveOn)}.` : 'Budget updated.')
      onPlanChange()
    })
  }

  function archive(budget: Budget) {
    const title = budget.name?.trim() || planMonth(budget.month)
    if (!window.confirm(`Close ${title}? The unused money will become unallocated again. Your spending history will remain.`)) return
    void perform(async () => {
      await accountRequest<void>(budgetPath(budget.id), { method: 'DELETE' })
      setEditor(undefined)
      reload()
      setNotice('Budget archived.')
      onPlanChange()
    })
  }

  const existing = editor && editor !== 'new' ? editor : undefined
  const totalPages = list ? Math.max(1, Math.ceil(Number(list.totalCount) / Number(list.pageSize))) : 1
  const history = list?.items.filter(budget => budget.id !== currentBudget?.id)
  const editBudget = (id: string) => void perform(async () => {
    const budget = await accountRequest<Budget>(budgetPath(id))
    detailReadScope.current = readScope
    setEditor(budget)
  })
  const fieldError = (name: string) => fieldErrors[name]?.length
    ? <span className="auth-error" role="alert">{fieldErrors[name].join(' ')}</span>
    : null

  const editorForm = editor && (
      <form className="plan-card plan-editor" key={existing?.id ?? 'new'} onSubmit={submit}>
        <h2 id={editorTitleId} ref={heading} tabIndex={-1}>{existing ? 'Budget details' : 'Create budget'}</h2>
        {error && <p className="auth-error" role="alert">{error}</p>}
        {existing && <BudgetAmounts budget={existing} localDate={localDate} />}
        {editor === 'new' && <p className="text-muted">Set aside part of a funding source for a monthly budget.</p>}
        {draft && !existing && <p role="status">{conflict
          ? 'Review your budgets before starting a new submission.'
          : pending ? 'Saving budget…' : 'The save could not be confirmed. Retry the same submission to avoid creating a duplicate.'}</p>}
        {!preferences && !existing && <p className="text-muted">{preferencesError || 'Loading budget defaults…'}
          {preferencesError && <button type="button" className="auth-text-action" onClick={reload}>Retry</button>}
        </p>}
        {(preferences || existing) && !existing?.archivedOn && <fieldset className="expense-fields" disabled={pending || Boolean(draft && !existing)}>
          {!existing && <>
            <label>Budget name<input name="name" required defaultValue={draft?.name} />{fieldError('name')}</label>
            <label>Month<input name="month" type="month" required value={createMonth ?? ''} onChange={event => {
              setDraftMonth(event.currentTarget.value)
              setFunding(null)
            }} />{fieldError('month')}</label>
            <label>Currency<select name="currency" value={createCurrency} required onChange={event => {
              setDraftCurrency(event.currentTarget.value as Currency)
              setFunding(null)
            }}>
              {currencies.map(code => <option key={code}>{code}</option>)}
            </select>{fieldError('currency')}</label>
            {createCurrency && <FundingPicker key={`${createCurrency}:${createMonth}`} currency={createCurrency} date={fundingDate}
              budgetCreation value={funding} onChange={setFunding} onOpenIncome={onOpenIncome} onRecordIncome={onOpenIncome} />}
            {fieldError('fundingsource')}
            {funding?.available && draftAmount && createCurrency && (() => {
              const amount = decimalAmountFromInput(draftAmount, createCurrency)
              if (!amount) return null
              const over = exceedsFunding(amount, funding.available)
              const remaining = subtractMoney(funding.available, amount)
              return over
                ? <p className="auth-error" role="alert">This amount exceeds the {planMoney(funding.available, createCurrency)} unallocated for {funding.label}.</p>
                : <p role="status">After creating this budget, {planMoney(remaining, createCurrency)} of {funding.label} will remain unallocated.</p>
            })()}
          </>}
          <label>{existing ? 'New budget amount' : 'Budget amount'}<input name="amount" inputMode="decimal" required
            defaultValue={existing?.pending?.amount ?? existing?.amount ?? draft?.amount}
            onChange={event => { if (!existing) setDraftAmount(event.currentTarget.value) }} />{fieldError('amount')}</label>
        </fieldset>}
        <div className="expense-actions">
          {!existing?.archivedOn && <button className="welcome-action welcome-action-primary" disabled={pending || (!preferences && !existing) || (conflict && !existing)}>
            {draft && !existing ? 'Retry same budget' : existing ? 'Schedule change' : 'Save budget'}
          </button>}
          {existing && !existing.archivedOn && <button className="auth-text-action" type="button" disabled={pending} onClick={() => archive(existing)}>Archive budget</button>}
          {conflict && !existing && <button className="auth-text-action" type="button" onClick={() => { setDraft(undefined); setConflict(false); setEditor(undefined) }}>Discard conflicting draft</button>}
          <button className="auth-text-action" type="button" disabled={pending} onClick={() => createDialog.current?.close()}>Close</button>
        </div>
      </form>
  )

  function openEditor(event: MouseEvent<HTMLButtonElement>, budget?: Budget) {
    editorTrigger.current = event.currentTarget
    setError('')
    setFieldErrors({})
    if (budget) editBudget(budget.id)
    else {
      if (!draft) { setDraftMonth(undefined); setDraftCurrency(undefined); setFunding(null) }
      setEditor('new')
    }
  }

  const historyReady = currentBudget !== undefined || Boolean(currentError || preferencesError)

  return (<>
    <section className="plan-workspace" hidden={!visible} aria-labelledby="dash-page-title">
      {notice && <p className="budget-notice" role="status">{notice}</p>}
      <dialog className="budget-create-dialog" ref={createDialog} aria-labelledby={editorTitleId}
        onClose={() => { setEditor(undefined); editorTrigger.current?.focus() }}
        onCancel={event => { if (pending) event.preventDefault() }}>
        {editor && editorForm}
      </dialog>
      <section aria-labelledby="current-budget-title">
        <h2 id="current-budget-title" className="budget-sr">Current monthly budget</h2>
        {currentError || preferencesError ? <p className="auth-error budget-notice" role="alert">{currentError || preferencesError}{' '}
          <button type="button" className="auth-text-action" onClick={reload}>Retry</button>
        </p> : !localDate || currentBudget === undefined ? <BudgetHeroSkeleton />
          : currentBudget ? <BudgetHero budget={currentBudget} localDate={localDate} disabled={pending} onView={event => openEditor(event, currentBudget)} />
            : <BudgetHeroEmpty month={planMonth(localDate)} currency={preferredCurrency ?? 'NGN'} />}
      </section>
      <section className="budget-allowance" aria-labelledby="budget-allowance-title" aria-busy={!allowance && !allowanceError || undefined}>
        <div className="budget-allowance-main">
          <span className="budget-allowance-icon"><Wallet size={20} aria-hidden="true" /></span>
          <div>
            <h2 id="budget-allowance-title">Daily allowance</h2>
            {allowanceError ? <p className="auth-error" role="alert">{allowanceError}</p>
              : !allowance ? <AllowanceAmountSkeleton />
                : allowance.dailyLimit === null ? <strong>No daily limit</strong>
                  : <strong>{planMoney(allowance.dailyLimit, allowance.currency)}</strong>}
          </div>
        </div>
        {!allowance && !allowanceError && <AllowanceMetaSkeleton />}
        {allowance && <p className="budget-allowance-meta">
          <RefreshCw size={15} aria-hidden="true" />{allowanceModeLabels[allowance.mode]}
          <span aria-hidden="true">|</span>
          <Layers size={15} aria-hidden="true" />Rollover {allowance.rolloverEnabled ? 'on' : 'off'}
        </p>}
        {allowanceError && <button className="auth-text-action" type="button" onClick={reload}>Retry allowance</button>}
        <button className="budget-allowance-edit" type="button" onClick={onEditAllowance}><Pencil size={16} aria-hidden="true" />Edit allowance</button>
      </section>
      <h2 className="budget-history-title">Budget history</h2>
      {listError && <p className="auth-error" role="alert">{listError}{' '}<button className="auth-text-action" onClick={reload}>Retry budgets</button></p>}
      {!list && !listError && <BudgetHistorySkeleton />}
      {historyReady && history?.length === 0 && <div className="budget-empty">
        <BudgetEmptyArt />
        <p>{totalPages > 1 ? 'No other budgets on this page.' : 'No other budgets recorded.'}</p>
      </div>}
      {historyReady && history?.map(budget => (
        <article className="budget-history-card" key={budget.id}>
          <div>
            <h3>{budget.name || planMonth(budget.month)} · {budget.currency}</h3>
            <p>{budgetStatus(budget, localDate).detail}</p>
            <p>{budget.funding ? budget.funding.label : 'Unfunded tracking budget'}</p>
          </div>
          <strong data-over={budget.remaining.startsWith('-') || undefined}>{planMoney(budget.remaining, budget.currency)}</strong>
          <button type="button" disabled={pending} onClick={event => openEditor(event, budget)}>View budget <ArrowRight size={15} aria-hidden="true" /></button>
        </article>
      ))}
      {totalPages > 1 && <nav className="budget-pages" aria-label="Budget pages">
        <button type="button" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Previous</button>
        <span>Page {page} of {totalPages}</span>
        <button type="button" disabled={page === totalPages} onClick={() => setPage(value => value + 1)}>Next</button>
      </nav>}
      <button className="budget-create" type="button" aria-haspopup="dialog" disabled={pending} onClick={event => openEditor(event)}>
        <Plus size={18} aria-hidden="true" />{draft ? 'Resume budget' : 'Create budget'}
      </button>
    </section>
    <section className="plan-workspace" hidden={!allowanceVisible} aria-labelledby="dash-page-title">
      {allowanceVisible && <>
        {preferencesError && <p className="auth-error" role="alert">{preferencesError}{' '}
          <button type="button" className="auth-text-action" onClick={reload}>Retry</button>
        </p>}
        {!preferences && !preferencesError && (
          <div className="plan-card">
            <SkeletonSection label="Loading allowance settings…" className="skeleton-stack">
              <SkeletonBar width="45%" height="1.05rem" radius=".45rem" />
              <SkeletonBar width="75%" height=".8rem" />
              {[0, 1, 2].map(key => (
                <div key={key}>
                  <SkeletonBar width="28%" height=".75rem" />
                  <SkeletonBar width="100%" height="2.85rem" radius=".85rem" style={{ marginTop: '.4rem' }} />
                </div>
              ))}
              <SkeletonBar width="100%" height="2.85rem" radius=".9rem" />
            </SkeletonSection>
          </div>
        )}
        {preferences && <div className="plan-card">
          <AllowanceEditor active currency={preferences.currency} timezone={preferences.timezone}
            financeRevision={financeRevision} onPlanChange={onPlanChange} onOpenBudgets={onOpenBudgets} />
        </div>}
      </>}
    </section>
  </>)
}

function budgetStatus(budget: Budget, localDate?: string) {
  if (budget.archivedOn) return { badge: 'Archived', tone: 'muted', detail: `Archived ${planDate(budget.archivedOn)}` }
  if (localDate && budget.effectiveOn > localDate) return { badge: 'Scheduled', tone: 'scheduled', detail: `Scheduled for ${planDate(budget.effectiveOn)}` }
  if (localDate && budget.month.slice(0, 7) < localDate.slice(0, 7)) return { badge: 'Past', tone: 'muted', detail: 'Past month' }
  return { badge: 'Active', tone: 'active', detail: `Active since ${planDate(budget.effectiveOn)}` }
}

function BudgetHero({ budget, localDate, disabled, onView }: { budget: Budget; localDate?: string; disabled: boolean; onView: (event: MouseEvent<HTMLButtonElement>) => void }) {
  const over = budget.remaining.startsWith('-')
  const percent = Math.max(0, Math.min(100, Number(budget.usedPercent) || 0))
  const status = budgetStatus(budget, localDate)
  return (
    <article className="budget-hero">
      <BudgetCurves />
      <div className="budget-hero-top">
        <p className="budget-hero-month"><Calendar size={16} aria-hidden="true" />{planMonth(budget.month)} · {budget.currency}</p>
        <span className="budget-status" data-tone={status.tone}><i />{status.badge}</span>
      </div>
      <p className="budget-hero-label">{over ? 'Over monthly budget' : 'Monthly budget remaining'}</p>
      {budget.name && <p className="budget-hero-label">{budget.name}</p>}
      <p className="budget-hero-note">{budget.funding ? `Funded from ${budget.funding.label}` : 'Unfunded tracking budget'}</p>
      <p className="budget-hero-amount">{planMoney(over ? budget.remaining.slice(1) : budget.remaining, budget.currency)}</p>
      <div className="budget-meter" data-over={over || undefined} role="progressbar" aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100} aria-label="Budget used">
        <span style={{ width: `${over ? 100 : percent}%` }} />
      </div>
      <div className="budget-hero-stats">
        <div><span>Spent</span><strong>{planMoney(budget.spent, budget.currency)}</strong></div>
        <div><span>Total budget</span><strong>{planMoney(budget.amount, budget.currency)}</strong></div>
      </div>
      {budget.pending && <p className="budget-hero-note">{planMoney(budget.pending.amount, budget.currency)} starts {planDate(budget.pending.effectiveOn)}.</p>}
      <div className="budget-hero-foot">
        <span>{status.detail}</span>
        <button type="button" disabled={disabled} onClick={onView}>View budget <ArrowRight size={16} aria-hidden="true" /></button>
      </div>
    </article>
  )
}

function BudgetHeroEmpty({ month, currency }: { month: string; currency: string }) {
  return (
    <article className="budget-hero budget-hero-empty">
      <BudgetCurves />
      <p className="budget-hero-month"><Calendar size={16} aria-hidden="true" />{month} · {currency}</p>
      <p className="budget-hero-label">No monthly budget yet</p>
      <p className="budget-hero-empty-copy">Set a spending target for this month. Expenses you record still count once a budget is active.</p>
    </article>
  )
}

function BudgetCurves() {
  return (
    <svg className="budget-hero-curves" viewBox="0 0 180 240" aria-hidden="true">
      <path d="M30 0c48 46 52 92 18 140s-18 78 22 100" />
      <path d="M78 0c42 52 34 104 2 150s-8 62 24 90" />
    </svg>
  )
}

function BudgetHeroSkeleton() {
  return (
    <article className="budget-hero budget-skeleton-hero" aria-busy="true">
      <p className="budget-sr" role="status">Loading current budget</p>
      <BudgetCurves />
      <div className="budget-hero-top">
        <span className="budget-skeleton-bar" data-hero data-w="wide" />
        <span className="budget-skeleton-bar" data-hero data-w="badge" />
      </div>
      <span className="budget-skeleton-bar" data-hero data-w="label" />
      <span className="budget-skeleton-bar" data-hero data-w="amount" />
      <span className="budget-skeleton-bar" data-hero data-w="meter" />
      <div className="budget-hero-stats">
        <div><span className="budget-skeleton-bar" data-hero data-w="stat-label" /><span className="budget-skeleton-bar" data-hero data-w="stat-value" /></div>
        <div><span className="budget-skeleton-bar" data-hero data-w="stat-label" /><span className="budget-skeleton-bar" data-hero data-w="stat-value" /></div>
      </div>
      <div className="budget-hero-foot">
        <span className="budget-skeleton-bar" data-hero data-w="foot" />
        <span className="budget-skeleton-bar" data-hero data-w="link" />
      </div>
    </article>
  )
}

function AllowanceAmountSkeleton() {
  return <span className="budget-skeleton-bar" data-w="allowance-amount" aria-hidden="true" />
}

function AllowanceMetaSkeleton() {
  return (
    <p className="budget-allowance-meta budget-skeleton-meta" aria-busy="true">
      <span className="budget-sr" role="status">Loading allowance</span>
      <span className="budget-skeleton-bar" data-w="meta" />
    </p>
  )
}

function BudgetHistorySkeleton() {
  return (
    <div className="budget-skeleton-history" aria-busy="true">
      <p className="budget-sr" role="status">Loading budget history</p>
      {[0, 1].map(key => (
        <article className="budget-history-card budget-skeleton-history-card" key={key}>
          <div>
            <span className="budget-skeleton-bar" data-w="history-title" />
            <span className="budget-skeleton-bar" data-w="history-detail" />
          </div>
          <span className="budget-skeleton-bar" data-w="history-amount" />
        </article>
      ))}
    </div>
  )
}

function BudgetEmptyArt() {
  return (
    <svg className="budget-empty-art" viewBox="0 0 96 80" aria-hidden="true">
      <path d="M30 20h28a3 3 0 0 1 3 3v34a3 3 0 0 1-3 3H30a3 3 0 0 1-3-3V23a3 3 0 0 1 3-3z" />
      <path d="M42 14h28a3 3 0 0 1 3 3v34a3 3 0 0 1-3 3H42" />
      <path d="M38 34h16M38 42h11" />
      <path className="budget-empty-spark" d="M66 20l1.1 2.4 2.5 1.1-2.5 1.1L66 27l-1.1-2.4-2.5-1.1 2.5-1.1z" />
    </svg>
  )
}

function BudgetAmounts({ budget, localDate, subordinate = false }: { budget: Budget; localDate?: string; subordinate?: boolean }) {
  const over = budget.remaining.startsWith('-')
  const percent = Math.max(0, Math.min(100, Number(budget.usedPercent) || 0))
  const status = budget.archivedOn ? `Archived ${planDate(budget.archivedOn)}`
    : localDate && budget.effectiveOn > localDate ? `Scheduled for ${planDate(budget.effectiveOn)}`
      : localDate && budget.month.slice(0, 7) < localDate.slice(0, 7) ? 'Past month'
        : `Active since ${planDate(budget.effectiveOn)}`
  const Heading = subordinate ? 'h3' : 'h2'
  return (
    <>
      <Heading>{planMonth(budget.month)} · {budget.currency}</Heading>
      {budget.name && <p><strong>{budget.name}</strong></p>}
      {budget.funding ? <>
        <p>Funded from {budget.funding.label}</p>
        <p>{planMoney(budget.funding.unallocated, budget.currency)} unallocated in this source</p>
        {budget.reserved != null && <p>{planMoney(budget.reserved, budget.currency)} reserved for this budget</p>}
      </> : <p className="text-muted">Unfunded tracking budget</p>}
      <strong className="plan-amount" data-over={over || undefined}>
        {planMoney(over ? budget.remaining.slice(1) : budget.remaining, budget.currency)} {over ? 'over budget' : 'remaining'}
      </strong>
      <p>{planMoney(budget.spent, budget.currency)} spent of {planMoney(budget.amount, budget.currency)}</p>
      <progress className="plan-progress" value={percent} max={100} aria-label="Budget used" />
      <p className="text-muted">{status}</p>
      {budget.pending && <p className="plan-note">{planMoney(budget.pending.amount, budget.currency)} starts {planDate(budget.pending.effectiveOn)}.</p>}
    </>
  )
}
