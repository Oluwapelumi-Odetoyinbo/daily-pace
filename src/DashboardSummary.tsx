import { useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { CategoryIcon, type Category } from './CategoryPage'
import { failureMessage } from './auth/accountFlows'
import { accountRequest, ApiError } from './auth/session'
import { planDate, planMoney, type Budget } from './budgets/spendingPlanApi'
import { ExpenseCategoryCard, QuickActionsCard, SpendingStreakCard, type ShortcutLabel, type SpendingStreak } from './DashboardQuickCards'
import { HomeIncomeSource, type IncomeSource } from './HomeIncomeSource'
import { calendarToday, formatExpenseAmount, type Currency } from './expenses/expenseApi'
import { fundingLabel, type FundingReference } from './expenses/fundingApi'
import './dashboard-summary.css'

type Summary = {
  asOf: string
  localDate: string
  timezone: string
  summaryCurrency: Currency
  streak: SpendingStreak | null
  selectedIncomeSource: IncomeSource | null
  activeBudget?: Budget | null
  paceScore?: { value: number | string; max: number | string } | null
  fundsSummary?: {
    openingFunds: string; recordedIncome: string; expenses: string; recordedNet: string
    sourceRemaining: string; reserved: string; unallocated: string; unassignedSpending: string; hasRecordedFunds: boolean
  } | null
  today: {
    spent: string
    otherCurrenciesPresent: boolean
    dailyLimit: string | null
    remaining: string | null
    incomeReceived?: string | null
    budgetSpent?: string | null
    outsideBudgetSpent?: string | null
    spentTowardLimit?: string | null
    spendingScope?: string | null
    scopedPace?: { status: string } | null
    pace: { status: string } | null
  }
  recentExpenses: {
    id: string
    amount: string
    currency: Currency
    expenseDate: string
    createdAt: string
    description: string | null
    funding?: FundingReference | null
    category: { id: string; name: string; icon: string; color: string; isArchived: boolean }
  }[]
}

const paceLabels: Record<string, string> = {
  on_track: 'On track', approaching_limit: 'Approaching limit', limit_reached: 'Limit reached', over_limit: 'Over limit',
}
const maxSnapshotAge = 60_000
const dateLabel = new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const headingDate = new Intl.DateTimeFormat('en-NG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const calendarDate = (date: string) => new Date(`${date}T12:00:00Z`)
const quickCategories = [
  { label: 'Food', names: ['food', 'food & dining'] },
  { label: 'Transport', names: ['transport', 'transportation'] },
  { label: 'Gifts', names: ['gifts', 'gift', 'gifts & donations'] },
  { label: 'Health', names: ['health', 'healthcare'] },
  { label: 'Groceries', names: ['groceries'] },
] as const

export function DashboardSummary({ onAddExpense, onViewExpenses, onAddIncome, onOpenIncome, onCreateBudget, onOpenBudgets, onCreateSavingsPlan, sourceId, onSourceChange, financeRevision }: {
  onAddExpense: (categoryId?: string) => void
  onViewExpenses: () => void
  onAddIncome: () => void
  onOpenIncome: () => void
  onCreateBudget: () => void
  onOpenBudgets: () => void
  onCreateSavingsPlan: () => void
  sourceId: string
  onSourceChange: (id: string) => void
  financeRevision: number
}) {
  const [snapshot, setSnapshot] = useState<Summary>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [categories, setCategories] = useState<Category[]>()
  const [categoryError, setCategoryError] = useState('')
  const [categoryRevision, retryCategories] = useState(0)
  const [sourceNotice, setSourceNotice] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [streakMessage, setStreakMessage] = useState('')
  const [streakError, setStreakError] = useState('')
  const confirmingRef = useRef(false)
  const loadedAt = useRef(0)
  const midnightCheck = useRef('')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    const query = sourceId ? `?${new URLSearchParams({ incomeSourceId: sourceId })}` : ''
    accountRequest<Summary>(`/api/dashboard/summary${query}`, { method: 'GET', signal: controller.signal }).then(value => {
      if (controller.signal.aborted) return
      loadedAt.current = Date.now()
      setSnapshot(value)
    }).catch(failure => {
      if (controller.signal.aborted) return
      if (sourceId && failure instanceof ApiError && failure.status === 404) {
        setSourceNotice('That income source is no longer available.')
        onSourceChange('')
      } else {
        setError(failureMessage(failure))
      }
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [revision, sourceId, onSourceChange, financeRevision])

  useEffect(() => {
    const controller = new AbortController()
    setCategoryError('')
    accountRequest<Category[]>('/api/categories?type=expense', { method: 'GET', signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setCategories(value)
    }).catch(failure => {
      if (!controller.signal.aborted) setCategoryError(failureMessage(failure))
    })
    return () => controller.abort()
  }, [categoryRevision])

  useEffect(() => {
    if (!snapshot || loading) return
    function onReturn() {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt.current >= maxSnapshotAge) {
        setRevision(value => value + 1)
      }
    }
    function checkDate() {
      if (!snapshot || document.hidden) return
      const date = calendarToday(snapshot.timezone)
      if (date !== snapshot.localDate && date !== midnightCheck.current) {
        midnightCheck.current = date
        setRevision(value => value + 1)
      }
    }
    const timer = window.setInterval(checkDate, 15_000)
    document.addEventListener('visibilitychange', onReturn)
    window.addEventListener('focus', onReturn)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('focus', onReturn)
    }
  }, [snapshot, loading])

  const currentDate = snapshot ? calendarToday(snapshot.timezone) : undefined
  const streak = snapshot?.streak
  const canConfirm = Boolean(streak && !streak.todayQualified && snapshot?.localDate === currentDate)
  const selectedSource = snapshot?.selectedIncomeSource?.incomeId === sourceId ? snapshot.selectedIncomeSource : undefined
  const categoryActions: Partial<Record<ShortcutLabel, () => void>> = {}
  for (const { label, names } of quickCategories) {
    const category = categories?.find(item => !item.isArchived && item.type === 'expense' && names.some(name => name === item.name.trim().toLowerCase()))
    if (category) categoryActions[label] = () => onAddExpense(category.id)
  }

  async function confirmNoSpend() {
    if (!canConfirm || loading || confirmingRef.current) return
    confirmingRef.current = true
    setConfirming(true)
    setStreakMessage('')
    setStreakError('')
    try {
      const result = await accountRequest<{ date: string; streak: SpendingStreak }>('/api/dashboard/no-spend-days/today', { method: 'POST' })
      setSnapshot(current => current?.localDate === result.date ? { ...current, streak: result.streak } : current)
      setStreakMessage('No-spend day confirmed.')
      setRevision(value => value + 1)
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 409) {
        setStreakError('Today may already have a spending record or confirmation. Check your updated streak.')
        setRevision(value => value + 1)
      } else {
        setStreakError(failureMessage(failure))
      }
    } finally {
      confirmingRef.current = false
      setConfirming(false)
    }
  }

  return (
    <>
      <header className="dash-hero">
        <div className="dash-hero-inner dash-summary-hero">
          {currentDate && (
            <div className="dash-summary-intro">
              <time className="dash-summary-date" dateTime={currentDate}>{headingDate.format(calendarDate(currentDate))}</time>
            </div>
          )}
          <div className="dash-summary-amount">
            {snapshot && snapshot.localDate === currentDate && (
              <dl className="dash-today-summary">
                <div>
                  <dt>Received today</dt>
                  <dd>{snapshot.today.incomeReceived != null
                    ? planMoney(snapshot.today.incomeReceived, snapshot.summaryCurrency)
                    : planMoney('0', snapshot.summaryCurrency)}</dd>
                </div>
                <div>
                  <dt>Spent today{snapshot.today.otherCurrenciesPresent ? ` · ${snapshot.summaryCurrency}` : ''}</dt>
                  <dd>{formatExpenseAmount(snapshot.today.spent, snapshot.summaryCurrency)}</dd>
                </div>
              </dl>
            )}
            {snapshot && snapshot.localDate !== currentDate && <>
              <h2>Spent on {dateLabel.format(calendarDate(snapshot.localDate))}
                {snapshot.today.otherCurrenciesPresent ? ` · ${snapshot.summaryCurrency}` : ''}</h2>
              <p className="dash-balance">{formatExpenseAmount(snapshot.today.spent, snapshot.summaryCurrency)}</p>
            </>}
            {snapshot && snapshot.localDate === currentDate && snapshot.activeBudget?.funding
              && (snapshot.today.budgetSpent != null || snapshot.today.outsideBudgetSpent != null) && (
              <ul className="dash-today-split">
                {snapshot.today.budgetSpent != null && <li>From budget {planMoney(snapshot.today.budgetSpent, snapshot.summaryCurrency)}</li>}
                {snapshot.today.outsideBudgetSpent != null && <li>Outside budget {planMoney(snapshot.today.outsideBudgetSpent, snapshot.summaryCurrency)}</li>}
              </ul>
            )}
            {loading && !snapshot && <p role="status">Loading spending summary…</p>}
            {error && !snapshot && <p>Spending summary unavailable.</p>}
            {snapshot && snapshot.today.dailyLimit !== null && (
              <div className="dash-summary-allowance">
                <p>Daily allowance {planMoney(snapshot.today.dailyLimit, snapshot.summaryCurrency)}</p>
                {snapshot.today.spentTowardLimit != null && <p>
                  {planMoney(snapshot.today.spentTowardLimit, snapshot.summaryCurrency)} toward today’s limit
                  {snapshot.today.spendingScope && snapshot.today.spendingScope !== 'account'
                    && snapshot.activeBudget?.funding && ' · Funded budget spending'}
                </p>}
                {(snapshot.today.scopedPace ?? snapshot.today.pace) && <p>
                  {paceLabels[(snapshot.today.scopedPace ?? snapshot.today.pace)?.status ?? '']}
                </p>}
                {snapshot.today.remaining !== null && <p>{snapshot.today.remaining.startsWith('-')
                  ? `${planMoney(snapshot.today.remaining.slice(1), snapshot.summaryCurrency)} over the limit`
                  : `${planMoney(snapshot.today.remaining, snapshot.summaryCurrency)} left today`}</p>}
              </div>
            )}
          </div>
          <div className="dash-summary-bar">
            <HomeIncomeSource key={financeRevision} sourceId={sourceId} selected={selectedSource} summaryLoading={loading}
              onSelect={id => { setSourceNotice(''); onSourceChange(id) }}
              action={
                <button className="dash-summary-link" type="button" onClick={onViewExpenses}>
                  <span>View expense history</span><ChevronRight size={17} aria-hidden="true" />
                </button>
              } />
            {sourceNotice && <p className="dash-summary-notice" role="status">{sourceNotice}</p>}
          </div>
        </div>
      </header>
      <div className="dash-home-body dash-summary-body">
        {error && <p className="dash-summary-error" role="alert">
          {snapshot ? 'Couldn’t refresh spending. Showing the last loaded summary.' : error}{' '}
          <button className="auth-text-action" type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}>Retry</button>
        </p>}
        <QuickActionsCard onAddExpense={() => onAddExpense()} onAddIncome={onAddIncome} onCreateSavingsPlan={onCreateSavingsPlan} />
        {snapshot && <FundingOverview snapshot={snapshot} onCreateBudget={onCreateBudget} onOpenBudgets={onOpenBudgets}
          onAddIncome={onAddIncome} onOpenIncome={onOpenIncome} />}
        <SpendingStreakCard streak={streak} loading={loading} confirming={confirming}
          onConfirmNoSpend={canConfirm && !loading ? confirmNoSpend : undefined}
          feedback={streakError ? <p className="auth-error" role="alert">{streakError}</p>
            : streakMessage ? <p role="status">{streakMessage}</p> : undefined} />
        <ExpenseCategoryCard actions={categoryActions} status={categoryError ? <p className="text-muted" role="alert">
            {categoryError}{' '}
            <button className="auth-text-action" type="button" onClick={() => retryCategories(value => value + 1)}>Retry categories</button>
          </p> : !categories ? <p className="text-muted" role="status">Loading expense categories…</p> : undefined} />
        {snapshot && <>
          <section aria-labelledby="summary-recent">
            <div className="dash-section-heading">
              <h2 id="summary-recent">Recent expenses</h2>
              <button className="dash-link" type="button" onClick={onViewExpenses}>View all</button>
            </div>
            {snapshot.recentExpenses.length === 0 ? <p className="text-muted mt-3">No expenses recorded yet.</p> : (
              <ul className="dash-expense-list">
                {snapshot.recentExpenses.map(expense => (
                  <li key={expense.id}>
                    <span className="expense-record-icon"><CategoryIcon icon={expense.category.icon} />
                      <span className="expense-category-dot" style={{ backgroundColor: expense.category.color }} aria-hidden="true" />
                    </span>
                    <span className="dash-expense-label">
                      <strong>{expense.description || expense.category.name}</strong>
                      <span>{expense.description && expense.description !== expense.category.name && `${expense.category.name} · `}
                        {expense.category.isArchived && 'Archived · '}<time dateTime={expense.expenseDate}>
                        {expense.expenseDate === currentDate ? 'Today' : dateLabel.format(calendarDate(expense.expenseDate))}
                      </time></span>
                      {fundingLabel(expense.funding) && <span>Paid from {fundingLabel(expense.funding)}</span>}
                    </span>
                    <strong className="dash-expense-amount">−{formatExpenseAmount(expense.amount, expense.currency)}</strong>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>}
      </div>
    </>
  )
}

function budgetUsagePercent(budget: Budget) {
  const raw = typeof budget.usedPercent === 'number' ? budget.usedPercent : Number(budget.usedPercent)
  return Number.isFinite(raw) ? raw : 0
}

function FundingOverview({ snapshot, onCreateBudget, onOpenBudgets, onAddIncome, onOpenIncome }: {
  snapshot: Summary
  onCreateBudget: () => void
  onOpenBudgets: () => void
  onAddIncome: () => void
  onOpenIncome: () => void
}) {
  const { activeBudget, fundsSummary, summaryCurrency, paceScore } = snapshot
  const money = (amount: string) => planMoney(amount, summaryCurrency)
  const usage = activeBudget ? budgetUsagePercent(activeBudget) : 0
  const progress = Math.min(100, Math.max(0, usage))
  return <>
    {activeBudget ? <section className="dash-quick-card dash-budget-card">
      <h2>{activeBudget.name || 'Monthly budget'}</h2>
      <p>{activeBudget.funding ? `Funded from ${activeBudget.funding.label}` : 'Unfunded tracking budget'}</p>
      <p>{planMoney(activeBudget.spent, activeBudget.currency)} spent of {planMoney(activeBudget.amount, activeBudget.currency)}</p>
      <p>{planMoney(activeBudget.remaining, activeBudget.currency)} remaining</p>
      <div className="dash-budget-progress" role="img"
        aria-label={`${usage > 100 ? 'Over budget' : `${Math.round(usage)} percent`} of this budget used`}>
        <span className="dash-budget-progress-fill" style={{ width: `${progress}%` }} />
      </div>
      {usage > 100 && <p className="text-muted">{Math.round(usage)}% of budget used</p>}
      {activeBudget.pending && <p>{planMoney(activeBudget.pending.amount, activeBudget.currency)} starts {planDate(activeBudget.pending.effectiveOn)}.</p>}
      <button className="dash-link" type="button" onClick={onOpenBudgets}>View budget</button>
    </section> : <section className="dash-quick-card dash-budget-card">
      <h2>No active budget</h2>
      <p className="text-muted">Create a funded budget to set money aside for a month.</p>
      <button className="welcome-action welcome-action-primary" type="button" onClick={onCreateBudget}>Create budget</button>
    </section>}
    {fundsSummary && <section className="dash-quick-card">
      <h2>Recorded funds remaining</h2>
      {!fundsSummary.hasRecordedFunds ? <>
        <p>No funds recorded yet</p>
        <div className="dash-card-actions">
          <button className="auth-text-action" type="button" onClick={onAddIncome}>Add income</button>
          <button className="auth-text-action" type="button" onClick={onOpenIncome}>Add existing funds</button>
        </div>
      </> : <>
        <p><strong>{money(fundsSummary.recordedNet)}</strong> remaining across all recorded activity</p>
        <dl className="dash-funding-values">
          <div><dt>Opening funds</dt><dd>{money(fundsSummary.openingFunds)}</dd></div>
          <div><dt>Income received</dt><dd>{money(fundsSummary.recordedIncome)}</dd></div>
          <div><dt>Total expenses</dt><dd>{money(fundsSummary.expenses)}</dd></div>
          <div><dt>Remaining in tracked sources</dt><dd>{money(fundsSummary.sourceRemaining)}</dd></div>
          <div><dt>Reserved in sources</dt><dd>{money(fundsSummary.reserved)}</dd></div>
          <div><dt>Unallocated in sources</dt><dd>{money(fundsSummary.unallocated)}</dd></div>
          <div><dt>Expenses without a funding source</dt><dd>{money(fundsSummary.unassignedSpending)}</dd></div>
        </dl>
      </>}
    </section>}
    {paceScore && <section className="dash-quick-card"><h2>Pace Score</h2><p>{paceScore.value}/{paceScore.max}</p></section>}
  </>
}
