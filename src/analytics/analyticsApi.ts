import { accountRequest } from '../auth/session'
import { formatExpenseAmount, parseExactDecimals, type Currency } from '../expenses/expenseApi'

export type AnalyticsFilters = { from: string; to: string; currency: Currency }
export type TrendInterval = 'day' | 'month'
export type CategoryType = 'expense' | 'income'

export type FinanceSummary = {
  from: string
  to: string
  currency: Currency
  timezone: string
  totalIncome: string
  totalExpenses: string
  netRecordedAmount: string
  incomeCount: number | string
  expenseCount: number | string
  otherCurrenciesPresent: boolean
}

export type TrendItem = {
  periodStart: string
  periodEnd: string
  totalIncome: string
  totalExpenses: string
  netRecordedAmount: string
}

export type FinanceTrends = {
  from: string
  to: string
  currency: Currency
  timezone: string
  interval: TrendInterval
  items: TrendItem[]
}

export type CategoryBreakdownItem = {
  categoryId: string
  name: string
  icon: string
  color: string
  isArchived: boolean
  amount: string
  percentage: number
  transactionCount: number | string
}

export type CategoryBreakdown = {
  currency: Currency
  type: CategoryType
  total: string
  items: CategoryBreakdownItem[]
}

const moneyFields = ['"totalIncome"', '"totalExpenses"', '"netRecordedAmount"'] as const

function financeQuery(filters: AnalyticsFilters) {
  return new URLSearchParams({ from: filters.from, to: filters.to, currency: filters.currency })
}

export function readFinanceSummary(filters: AnalyticsFilters, signal: AbortSignal) {
  return accountRequest<FinanceSummary>(`/api/finances/summary?${financeQuery(filters)}`, {
    method: 'GET', signal, parse: text => parseExactDecimals(text, moneyFields),
  })
}

export function readFinanceTrends(filters: AnalyticsFilters, interval: TrendInterval, signal: AbortSignal) {
  const query = financeQuery(filters)
  query.set('interval', interval)
  return accountRequest<FinanceTrends>(`/api/finances/trends?${query}`, {
    method: 'GET', signal, parse: text => parseExactDecimals(text, moneyFields),
  })
}

export function readCategoryBreakdown(filters: AnalyticsFilters, type: CategoryType, signal: AbortSignal) {
  const query = financeQuery(filters)
  query.set('type', type)
  return accountRequest<CategoryBreakdown>(`/api/finances/categories/summary?${query}`, {
    method: 'GET', signal, parse: text => parseExactDecimals(text, ['"total"', '"amount"']),
  })
}

/** Exact minor units for a signed two-decimal string; never floats. */
export function minorUnits(amount: string): bigint {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(String(amount).trim())
  if (!match) return 0n
  const units = BigInt(match[2]) * 100n + BigInt((match[3] ?? '').padEnd(2, '0') || '0')
  return match[1] ? -units : units
}

export function formatSignedAmount(amount: string, currency: Currency) {
  const units = minorUnits(amount)
  const absolute = String(amount).trim().replace(/^-/, '')
  const formatted = formatExpenseAmount(absolute, currency)
  return units < 0n ? `−${formatted}` : formatted
}

/** Bar height as a percentage of the largest value, from exact units. */
export function relativeHeight(amount: string, maxUnits: bigint) {
  if (maxUnits <= 0n) return 0
  const units = minorUnits(amount)
  const absolute = units < 0n ? -units : units
  return Number((absolute * 10_000n) / maxUnits) / 100
}
