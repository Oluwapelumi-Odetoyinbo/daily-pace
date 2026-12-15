import { useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { CategoryIcon, type Category } from './CategoryPage'
import { failureMessage } from './auth/accountFlows'
import { accountRequest, ApiError } from './auth/session'
import { planMoney } from './budgets/spendingPlanApi'
import { ExpenseCategoryCard, QuickActionsCard, SpendingStreakCard, type ShortcutLabel, type SpendingStreak } from './DashboardQuickCards'
import { HomeIncomeSource, type IncomeSource } from './HomeIncomeSource'
import { calendarToday, formatExpenseAmount, type Currency } from './expenses/expenseApi'
import './dashboard-summary.css'

type Summary = {
  asOf: string
  localDate: string
  timezone: string
  summaryCurrency: Currency
  streak: SpendingStreak | null
  selectedIncomeSource: IncomeSource | null
  today: {
    spent: string
    otherCurrenciesPresent: boolean
    dailyLimit: string | null
    remaining: string | null
    pace: null
  }
  recentExpenses: {
    id: string
    amount: string
    currency: Currency
    expenseDate: string
    createdAt: string
    description: string | null
    category: { id: string; name: string; icon: string; color: string; isArchived: boolean }
  }[]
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

export function DashboardSummary({ name, onAddExpense, onViewExpenses, onAddIncome, onCreateReminder, sourceId, onSourceChange, financeRevision }: {
  name: string
  onAddExpense: (categoryId?: string) => void
  onViewExpenses: () => void
  onAddIncome: () => void
  onCreateReminder: () => void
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
  const hour = snapshot ? Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: snapshot.timezone }).format()) : undefined
  const greeting = hour === undefined ? 'Hi' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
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
          <div className="dash-summary-intro">
            <h1>{greeting}, {name}</h1>
            {currentDate && <time className="dash-summary-date" dateTime={currentDate}>{headingDate.format(calendarDate(currentDate))}</time>}
          </div>
          <div className="dash-summary-amount">
            <h2>{snapshot && snapshot.localDate !== currentDate ? `Spent on ${dateLabel.format(calendarDate(snapshot.localDate))}` : 'Spent today'}
              {snapshot?.today.otherCurrenciesPresent ? ` · ${snapshot.summaryCurrency}` : ''}</h2>
            {snapshot && <p className="dash-balance">{formatExpenseAmount(snapshot.today.spent, snapshot.summaryCurrency)}</p>}
            {loading && !snapshot && <p role="status">Loading spending summary…</p>}
            {error && !snapshot && <p>Spending summary unavailable.</p>}
            {snapshot && snapshot.today.dailyLimit !== null && (
              <div className="dash-summary-allowance">
                <p>Daily allowance {planMoney(snapshot.today.dailyLimit, snapshot.summaryCurrency)}</p>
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
        <QuickActionsCard onAddExpense={() => onAddExpense()} onAddIncome={onAddIncome} onCreateReminder={onCreateReminder} />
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
