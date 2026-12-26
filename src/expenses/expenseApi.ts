import { type FundingReference } from './fundingApi'

export const currencies = ['NGN', 'USD', 'GBP', 'EUR', 'GHS', 'CAD', 'ZAR'] as const
export const paymentMethods = { cash: 'Cash', card: 'Card', bank_transfer: 'Bank transfer', mobile_money: 'Mobile money', other: 'Other' }
export type Currency = typeof currencies[number]
export type PaymentMethod = keyof typeof paymentMethods
export type ExpenseValues = {
  categoryId: string
  amount: string
  expenseDate: string
  paymentMethod: PaymentMethod
  description: string | null
  notes: string | null
  incomeSourceId?: string | null
  openingFundsId?: string | null
  budgetId?: string | null
}
export type ExpenseDraft = ExpenseValues & { clientSubmissionId: string; currency: Currency }
export type Expense = Omit<ExpenseDraft, 'categoryId'> & {
  id: string
  category: { id: string; name: string; isArchived: boolean }
  createdAt: string
  updatedAt: string
  funding?: FundingReference | null
}
export type ExpensePage = { items: Expense[]; page: number | string; pageSize: number | string; totalCount: number | string }

export function calendarToday(timezone: string, date = Date.now()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function decimalAmount(input: string) {
  if (!/^\d{1,17}(?:\.\d{1,2})?$/.test(input)) return null
  const [whole, fraction = ''] = input.split('.')
  const cents = fraction.padEnd(2, '0')
  const units = BigInt(whole)
  const max = 10_000_000_000_000_000n
  if (units > max || (units === max && cents !== '00')) return null
  return units || cents !== '00' ? `${units}.${cents}` : null
}

export function decimalAmountFromInput(input: string, currency: Currency) {
  const symbol = new Intl.NumberFormat('en-NG', { style: 'currency', currency })
    .formatToParts(0).find(part => part.type === 'currency')?.value
  let amount = input.trim()
  if (amount.slice(0, currency.length).toUpperCase() === currency) {
    amount = amount.slice(currency.length).trimStart()
  } else if (symbol && amount.startsWith(symbol)) {
    amount = amount.slice(symbol.length).trimStart()
  }
  if (amount.includes(',') && !/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(amount)) return null
  return decimalAmount(amount.replaceAll(',', ''))
}

export function serializeExpense(body: object) {
  const { amount, ...fields } = body as ExpenseValues
  const decimal = decimalAmount(amount)
  if (!decimal) throw new Error('Invalid expense amount')
  const otherFields = JSON.stringify(fields).slice(1, -1)
  return `{${otherFields ? otherFields + ',' : ''}"amount":${decimal}}`
}

export function parseExpense(text: string): unknown {
  return parseExactDecimals(text, ['"amount"'])
}

export function parseExactDecimals(text: string, fields: readonly string[]): unknown {
  // Read amount literals before JSON.parse can round them. Match whole strings so
  // quoted text inside a description or note is left untouched.
  let previous = ''
  let previousEnd = 0
  const tokens = /"(?:\\[\s\S]|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  const preserved = text.replace(tokens, (token, offset: number) => {
    const amount = fields.includes(previous) && !token.startsWith('"') && /^\s*:\s*$/.test(text.slice(previousEnd, offset))
    previous = token
    previousEnd = offset + token.length
    return amount ? JSON.stringify(token) : token
  })
  return JSON.parse(preserved)
}

export function formatExpenseAmount(amount: string, currency: Currency) {
  const decimal = String(amount)
  if (!/^\d+(?:\.\d{1,2})?$/.test(decimal)) return `${currency} ${amount}`
  const [whole, fraction = ''] = decimal.split('.')
  const formatter = new Intl.NumberFormat('en-NG', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 })
  return formatter.formatToParts(BigInt(whole)).map(part => part.type === 'fraction' ? fraction.padEnd(2, '0') : part.value).join('')
}
