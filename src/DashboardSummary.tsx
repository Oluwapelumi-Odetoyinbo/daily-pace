import { useEffect, useRef, useState } from 'react'
import { CategoryIcon } from './CategoryPage'
import { failureMessage } from './auth/accountFlows'
import { accountRequest } from './auth/session'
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
    dailyLimit: null
    remaining: null
    pace: null
  }
  streak: null
  paceScore: null
  week: { date: string; spent: string; dailyLimit: null }[]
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
const weekday = new Intl.DateTimeFormat('en-NG', { weekday: 'short', timeZone: 'UTC' })
const dateLabel = new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const calendarDate = (date: string) => new Date(`${date}T12:00:00Z`)

function toMinorUnits(amount: string) {
  const [whole, fraction = ''] = amount.split('.')
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
}

export function DashboardSummary({ name, onAddExpense, onViewExpenses }: {
  name: string
  onAddExpense: () => void
  onViewExpenses: () => void
}) {
  const [snapshot, setSnapshot] = useState<Summary>()
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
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
  const maxSpent = snapshot?.week.reduce((max, day) => {
    const spent = toMinorUnits(day.spent)
    return spent > max ? spent : max
  }, 0n) ?? 0n

  return (
    <>
      <header className="dash-hero">
        <div className="dash-hero-inner dash-summary-hero">
          <h1>Hi, {name}.</h1>
          <div className="dash-summary-amount">
            <h2>{snapshot && snapshot.localDate !== currentDate ? `Spent on ${dateLabel.format(calendarDate(snapshot.localDate))}` : 'Spent today'}
              {snapshot?.today.otherCurrenciesPresent ? ` · ${snapshot.summaryCurrency}` : ''}</h2>
            {snapshot && <p className="dash-balance">{formatExpenseAmount(snapshot.today.spent, snapshot.summaryCurrency)}</p>}
            {loading && !snapshot && <p role="status">Loading spending summary…</p>}
            {error && !snapshot && <p>Spending summary unavailable.</p>}
            {snapshot && snapshot.today.dailyLimit === null && <p className="dash-no-limit">No daily limit set</p>}
          </div>
          <div className="dash-summary-actions">
            <button className="welcome-action welcome-action-primary" type="button" onClick={onAddExpense}>Add expense</button>
            <button className="dash-summary-link" type="button" onClick={onViewExpenses}>View expense history</button>
          </div>
        </div>
      </header>
      <div className="dash-home-body dash-summary-body">
        {error && <p className="dash-summary-error" role="alert">
          {snapshot ? 'Couldn’t refresh spending. Showing the last loaded summary.' : error}{' '}
          <button className="auth-text-action" type="button" disabled={loading} onClick={() => setRevision(value => value + 1)}>Retry</button>
        </p>}
        {snapshot && <>
          <section aria-labelledby="summary-week">
            <div className="dash-section-heading">
              <h2 id="summary-week">Your week</h2>
              <span className="text-muted">{snapshot.summaryCurrency}</span>
            </div>
            <ol className="dash-week-bars dash-summary-week">
              {snapshot.week.map(day => {
                const isToday = day.date === currentDate
                const height = maxSpent ? Number(toMinorUnits(day.spent) * 100n / maxSpent) : 0
                const amount = formatExpenseAmount(day.spent, snapshot.summaryCurrency)
                return (
                  <li key={day.date} data-today={isToday || undefined}>
                    <span className="dash-week-track" aria-hidden="true"><span style={{ height: `${height}%` }} /></span>
                    <span>{isToday ? 'Today' : weekday.format(calendarDate(day.date))}</span>
                    <span className="dash-summary-day-amount">{amount}</span>
                  </li>
                )
              })}
            </ol>
          </section>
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
                    <strong className="dash-expense-amount">{formatExpenseAmount(expense.amount, expense.currency)}</strong>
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
