import { accountRequest } from '../auth/session'
import { type Currency, parseExactDecimals } from './expenseApi'

export type FundingSource = { kind: string; id: string }
export type FundingBalance = {
  source: FundingSource; label: string; currency: Currency; effectiveOn: string
  amount: string; spent: string; remaining: string; reserved: string; unallocated: string; archived: boolean
}
export type FundingReference = {
  mode: string; budgetId: string | null; budgetName: string | null
  source: FundingSource | null; sourceLabel: string | null
}
export type FundingOption = {
  field: 'incomeSourceId' | 'openingFundsId' | 'budgetId'
  id: string
  source?: FundingSource
  label: string
  currency: Currency
  available?: string
  effectiveOn?: string
  month?: string
}

export const openingFundsPath = '/api/opening-funds'
export const openingFundPath = (id: string) => `${openingFundsPath}/${encodeURIComponent(id)}`

export function parseFundingAmounts(text: string) {
  return parseExactDecimals(text, ['"amount"', '"spent"', '"remaining"', '"reserved"', '"unallocated"'])
}

export function readFundingSource(source: FundingSource, signal: AbortSignal) {
  return accountRequest<FundingBalance>(
    `/api/funding-sources/${encodeURIComponent(source.kind)}/${encodeURIComponent(source.id)}`,
    { method: 'GET', signal, parse: parseFundingAmounts },
  )
}

export function readOpeningFunds(page: number, signal: AbortSignal) {
  return accountRequest<{ items: FundingBalance[]; totalCount: number | string; pageSize: number | string }>(
    `${openingFundsPath}?page=${page}&pageSize=20`, { method: 'GET', signal, parse: parseFundingAmounts },
  )
}

export function fundingLabel(funding?: FundingReference | null) {
  if (!funding) return undefined
  return [funding.budgetName ?? (funding.budgetId ? 'Funded budget' : null), funding.sourceLabel].filter(Boolean).join(' · ') || undefined
}

export function recordedFunding(funding: FundingReference | null | undefined, incomeId: string | null | undefined, currency: Currency): FundingOption | undefined {
  if (funding?.budgetId) return { field: 'budgetId', id: funding.budgetId, label: fundingLabel(funding) ?? 'Funded budget', currency }
  const source = funding?.source
  if (source) return {
    field: source.kind === 'income' ? 'incomeSourceId' : 'openingFundsId',
    id: source.id, source, label: funding.sourceLabel ?? 'Saved funding source', currency,
  }
  if (incomeId) return { field: 'incomeSourceId', id: incomeId, label: 'Linked income source', currency }
}

export function minorUnits(amount: string) {
  const [whole, fraction = ''] = amount.replace(/^-/, '').split('.')
  return (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))) * (amount.startsWith('-') ? -1n : 1n)
}

export function subtractMoney(available: string, amount: string) {
  const result = minorUnits(available) - minorUnits(amount)
  const negative = result < 0n
  const abs = negative ? -result : result
  const whole = abs / 100n
  const fraction = String(abs % 100n).padStart(2, '0')
  return `${negative ? '-' : ''}${whole}.${fraction}`
}
