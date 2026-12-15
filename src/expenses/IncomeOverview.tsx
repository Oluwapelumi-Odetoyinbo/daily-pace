import { ArrowDownLeft, Calendar, Layers, ReceiptText } from 'lucide-react'
import { useEffect, useState } from 'react'
import { accountRequest } from '../auth/session'
import { planMonth } from '../budgets/spendingPlanApi'
import { type Currency, formatExpenseAmount, parseExactDecimals } from './expenseApi'

type Month = { total: string; currency: Currency; categories: number; entries: number }
type MonthlyTotal = { currency: Currency; totalIncome: string; incomeCount: string | number }
type CategorySummary = { items: { transactionCount: number | string }[] }

export function IncomeOverview({ today, currency, revision }: { today?: string; currency?: Currency; revision: number }) {
  const [month, setMonth] = useState<Month>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!today || !currency) return
    const controller = new AbortController()
    const query = new URLSearchParams({ From: today.slice(0, 7) + '-01', To: today, Currency: currency })
    const options = { method: 'GET' as const, signal: controller.signal }
    setMonth(undefined)
    setError(false)
    void Promise.all([
      accountRequest<MonthlyTotal>(`/api/finances/summary?${query}`, {
        ...options, parse: text => parseExactDecimals(text, ['"totalIncome"']),
      }),
      accountRequest<CategorySummary>(`/api/finances/categories/summary?${query}&Type=income`, options),
    ]).then(([total, categories]) => {
      if (!controller.signal.aborted) {
        setMonth({
          total: total.totalIncome,
          currency: total.currency,
          entries: Number(total.incomeCount) || 0,
          categories: categories.items.filter(item => Number(item.transactionCount) > 0).length,
        })
      }
    }).catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [today, currency, revision, retry])

  if (error) {
    return (
      <p className="auth-error income-notice" role="alert">
        Monthly income totals are unavailable.{' '}
        <button className="auth-text-action" type="button" onClick={() => setRetry(value => value + 1)}>Retry</button>
      </p>
    )
  }

  if (!month) return <IncomeHeroSkeleton monthLabel={today ? `${planMonth(today)} · ${currency}` : undefined} />
  return <IncomeHero month={month} today={today!} />
}

function IncomeHero({ month, today }: { month: Month; today: string }) {
  const categoryLabel = month.categories === 1 ? 'category' : 'categories'
  const entryLabel = month.entries === 1 ? 'entry' : 'entries'
  return (
    <article className="income-hero">
      <IncomeHeroCurves />
      <div className="income-hero-top">
        <p className="income-hero-month"><Calendar size={16} aria-hidden="true" />{planMonth(today)} · {month.currency}</p>
        <span className="income-hero-badge" aria-hidden="true"><ArrowDownLeft size={18} /></span>
      </div>
      <p className="income-hero-label">Income this month</p>
      <p className="income-hero-amount">{formatExpenseAmount(month.total, month.currency)}</p>
      <div className="income-hero-stats">
        <IncomeHeroStat icon={Layers} label={`${month.categories} ${categoryLabel}`} />
        <IncomeHeroStat icon={ReceiptText} label={`${month.entries} ${entryLabel}`} />
      </div>
    </article>
  )
}

function IncomeHeroStat({ icon: Icon, label }: { icon: typeof Layers; label: string }) {
  return (
    <div className="income-hero-stat">
      <Icon size={16} aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

function IncomeHeroSkeleton({ monthLabel }: { monthLabel?: string }) {
  return (
    <article className="income-hero income-skeleton-hero" aria-busy="true">
      <p className="income-sr" role="status">Loading income summary</p>
      <IncomeHeroCurves />
      <div className="income-hero-top">
        {monthLabel ? <p className="income-hero-month">{monthLabel}</p> : <span className="income-skeleton-bar" data-hero data-w="wide" />}
        <span className="income-skeleton-bar" data-hero data-w="badge" />
      </div>
      <span className="income-skeleton-bar" data-hero data-w="label" />
      <span className="income-skeleton-bar" data-hero data-w="amount" />
      <div className="income-hero-stats income-skeleton-stats">
        <span className="income-skeleton-bar" data-hero data-w="foot" />
        <span className="income-skeleton-bar" data-hero data-w="foot" />
      </div>
    </article>
  )
}

function IncomeHeroCurves() {
  return (
    <svg className="income-hero-curves" viewBox="0 0 180 240" aria-hidden="true">
      <path d="M30 0c48 46 52 92 18 140s-18 78 22 100" />
      <path d="M78 0c42 52 34 104 2 150s-8 62 24 90" />
    </svg>
  )
}