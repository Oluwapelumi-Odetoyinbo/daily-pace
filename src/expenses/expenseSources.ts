import { accountRequest } from '../auth/session'
import { type Currency, parseExactDecimals } from './expenseApi'

export type ExpenseSource = {
  incomeId: string
  label: string
  currency: Currency
  incomeDate: string
  remaining: string
  reserved?: string | null
  unallocated?: string | null
}

export type IncomeSourceSummary = ExpenseSource & {
  incomeAmount: string
  allocatedSpent: string
  expenseCount: number | string
}

function parseSourceAmounts(text: string) {
  return parseExactDecimals(text, ['"incomeAmount"', '"allocatedSpent"', '"remaining"', '"reserved"', '"unallocated"'])
}

export function readIncomeSource(id: string, signal: AbortSignal) {
  return accountRequest<IncomeSourceSummary>(`/api/incomes/${encodeURIComponent(id)}/summary`, {
    method: 'GET', signal, parse: parseSourceAmounts,
  })
}

export function readExpenseSources(currency: Currency | '', page: number, signal: AbortSignal) {
  const query = new URLSearchParams({ Page: String(page), PageSize: '20' })
  if (currency) query.set('Currency', currency)
  return accountRequest<{ items: ExpenseSource[]; pageSize: number | string; totalCount: number | string }>(`/api/incomes/sources?${query}`, {
    method: 'GET', signal, parse: parseSourceAmounts,
  })
}
