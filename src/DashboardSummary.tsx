import { useEffect, useRef, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { CategoryIcon, type Category } from './CategoryPage'
import { failureMessage } from './auth/accountFlows'
import { accountRequest } from './auth/session'
import { planMoney } from './budgets/spendingPlanApi'
import { ExpenseCategoryCard, QuickActionsCard, SpendingStreakCard, type ShortcutLabel } from './DashboardQuickCards'
import { calendarToday, formatExpenseAmount, type Currency } from './expenses/expenseApi'
import './dashboard-summary.css'

type Summary = {
  asOf: string
  localDate: string
  timezone: string
  summaryCurrency: Currency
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

export function DashboardSummary({ name, onAddExpense, onViewExpenses, onAddIncome, onCreateReminder, onViewBudgets, onEditAllowance }: {
  name: string
  onAddExpense: (categoryId?: string) => void
  onViewExpenses: () => void
  onAddIncome: () => void
  onCreateReminder: () => void
  onViewBudgets: () => void
  onEditAllowance: () => void
}) {
  const [snapshot, setSnapshot] = useState<Summary>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  const [categories, setCategories] = useState<Category[]>()
  const [categoryError, setCategoryError] = useState('')
  const [categoryRevision, retryCategories] = useState(0)
  const loadedAt = useRef(0)
  const midnightCheck = useRef('')

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    accountRequest<Summary>('/api/dashboard/summary', { method: 'GET', signal: controller.signal }).then(value => {
      if (controller.signal.aborted) return
      loadedAt.current = Date.now()
      setSnapshot(value)
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failureMessage(failure))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [revision])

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
  const hour = snapshot ? Number(new Intl.DateTimeFormat('en', { hour: 'numeric', hourCycle: 'h23', timeZone: snapshot.timezone }).format()) : undefined
  const greeting = hour === undefined ? 'Hi' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening'
  const categoryActions: Partial<Record<ShortcutLabel, () => void>> = {}
  for (const { label, names } of quickCategories) {
    const category = categories?.find(item => !item.isArchived && item.type === 'expense' && names.some(name => name === item.name.trim().toLowerCase()))
    if (category) categoryActions[label] = () => onAddExpense(category.id)
  }

  return (
    <>
      <header className="dash-hero">
        <div className="dash-hero-inner dash-summary-hero">
          <div className="col-start-1">
            <h1>{greeting}, {name}</h1>
            {currentDate && <time className="dash-no-limit" dateTime={currentDate}>{headingDate.format(calendarDate(currentDate))}</time>}
          </div>
          <div className="dash-summary-amount">
            <h2>{snapshot && snapshot.localDate !== currentDate ? `Spent on ${dateLabel.format(calendarDate(snapshot.localDate))}` : 'Spent today'}
              {snapshot?.today.otherCurrenciesPresent ? ` · ${snapshot.summaryCurrency}` : ''}</h2>
            {snapshot && <p className="dash-balance">{formatExpenseAmount(snapshot.today.spent, snapshot.summaryCurrency)}</p>}
            {loading && !snapshot && <p role="status">Loading spending summary…</p>}
            {error && !snapshot && <p>Spending summary unavailable.</p>}
            {snapshot && (snapshot.today.dailyLimit === null
              ? <button className="dash-summary-link" type="button" onClick={onEditAllowance}><span>Set daily allowance</span><ChevronRight size={17} aria-hidden="true" /></button>
              : <div className="dash-no-limit">
                <p>Daily allowance: {planMoney(snapshot.today.dailyLimit, snapshot.summaryCurrency)}</p>
                {snapshot.today.remaining !== null && <p>{snapshot.today.remaining.startsWith('-')
                  ? `${planMoney(snapshot.today.remaining.slice(1), snapshot.summaryCurrency)} over the limit`
                  : `${planMoney(snapshot.today.remaining, snapshot.summaryCurrency)} left today`}</p>}
              </div>)}
          </div>
          <div className="dash-summary-actions">
            <button className="dash-summary-link" type="button" onClick={onViewBudgets}>
              <span>View budgets</span><ChevronRight size={17} aria-hidden="true" />
            </button>
            <button className="dash-summary-link" type="button" onClick={onViewExpenses}>
              <span>View expense history</span><ChevronRight size={17} aria-hidden="true" />
            </button>
          </div>
        </div>
      </header>
      <div className="dash-home-body dash-summary-body">
        {error && <p className="dash-summary-error" role="alert">
          {snapshot ? 'Couldn’t refresh spending. Showing the last loaded summary.' : error}{' '}
          <button className="auth-text-action" type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}>Retry</button>
        </p>}
        <QuickActionsCard onAddExpense={() => onAddExpense()} onAddIncome={onAddIncome} onCreateReminder={onCreateReminder} />
        <SpendingStreakCard />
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
                      <span>{expense.category.name}{expense.category.isArchived ? ' (archived)' : ''} · <time dateTime={expense.expenseDate}>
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
