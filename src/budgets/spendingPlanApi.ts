import { accountRequest } from '../auth/session'
import { type Currency, formatExpenseAmount } from '../expenses/expenseApi'
import { type FundingBalance, type FundingSource } from '../expenses/fundingApi'

export const budgetsPath = '/api/budgets'
export const fundedBudgetsPath = `${budgetsPath}/funded`
export const allowanceSettingsPath = '/api/allowances/settings'
export const allowanceTodayPath = '/api/allowances/today'
export const allowanceHistoryPath = '/api/allowances/history'
export const budgetPath = (id: string) => `${budgetsPath}/${encodeURIComponent(id)}`

export type BudgetDraft = { clientSubmissionId: string; month: string; currency: Currency; amount: string; name: string; fundingSource: FundingSource }
export type Budget = {
  id: string
  month: string
  currency: Currency
  amount: string
  spent: string
  remaining: string
  usedPercent: number | string
  status: string
  effectiveOn: string
  archivedOn: string | null
  pending: { amount: string; effectiveOn: string } | null
  name?: string | null
  funding?: FundingBalance | null
  fundingMode?: string
  reserved?: string | null
}
export type BudgetPage = { items: Budget[]; pageSize: number | string; totalCount: number | string }

export type AllowanceMode = 'none' | 'manual' | 'automatic'
export type AllowanceConfiguration = {
  mode: AllowanceMode
  currency: Currency | null
  dailyAmount: string | null
  rolloverEnabled: boolean
  effectiveOn: string | null
}
export type AllowanceSettings = { current: AllowanceConfiguration; pending: AllowanceConfiguration | null }
export type AllowanceDay = {
  localDate: string
  currency: Currency
  mode: AllowanceMode
  baseAllowance: string | null
  rolloverAmount: string | null
  dailyLimit: string | null
  spent: string
  remaining: string | null
  rolloverEnabled: boolean
  spendingScope?: string
  budgetId?: string | null
}
export type RegionalPreferences = { currency: Currency; timezone: string }

export async function readCurrentBudget(localDate: string, currency: Currency, signal: AbortSignal) {
  const query = new URLSearchParams({ Month: localDate.slice(0, 7), Currency: currency, PageSize: '20' })
  for (let page = 1; ; page += 1) {
    query.set('Page', String(page))
    const result = await accountRequest<BudgetPage>(`${budgetsPath}?${query}`, { method: 'GET', signal })
    const budget = result.items.find(item => !item.archivedOn && item.effectiveOn <= localDate)
    if (budget) return budget
    if (page * Number(result.pageSize) >= Number(result.totalCount)) return null
    if (!result.items.length) throw new Error('Incomplete monthly budget results')
  }
}

export const allowanceModeLabels = { none: 'Tracking only', manual: 'Manual', automatic: 'Automatic' }
const dateFormatter = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const monthFormatter = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
export const planDate = (date: string) => dateFormatter.format(new Date(`${date}T12:00:00Z`))
export const planMonth = (month: string) => monthFormatter.format(new Date(`${month.slice(0, 7)}-01T12:00:00Z`))

export function planMoney(amount: string, currency: Currency) {
  return amount.startsWith('-') ? `−${formatExpenseAmount(amount.slice(1), currency)}` : formatExpenseAmount(amount, currency)
}
