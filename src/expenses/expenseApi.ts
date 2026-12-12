import { accountRequest } from '../auth/session'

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
}
export type ExpenseDraft = ExpenseValues & { clientSubmissionId: string; currency: Currency }
export type Expense = Omit<ExpenseDraft, 'categoryId'> & {
  id: string
  category: { id: string; name: string; isArchived: boolean }
  createdAt: string
  updatedAt: string
}
export type ExpensePage = { items: Expense[]; page: number | string; pageSize: number | string; totalCount: number | string }
export const expensePath = '/api/expenses'
export const detailPath = (id: string) => `${expensePath}/${encodeURIComponent(id)}`

export function calendarToday(timezone: string) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts()
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(value => value.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

export function decimalAmount(input: string) {
  if (!/^\d{1,16}(?:\.\d{1,2})?$/.test(input)) return null
  const [whole, fraction = ''] = input.split('.')
  const cents = fraction.padEnd(2, '0')
  return BigInt(whole) || cents !== '00' ? `${BigInt(whole)}.${cents}` : null
}

export function serializeExpense(body: object) {
  const { amount, ...fields } = body as ExpenseValues
  const decimal = decimalAmount(amount)
  if (!decimal) throw new Error('Invalid expense amount')
  return `{${JSON.stringify(fields).slice(1, -1)},"amount":${decimal}}`
}

export function parseExpense(text: string): unknown {
  // Read amount literals before JSON.parse can round them. Match whole strings so
  // quoted text inside a description or note is left untouched.
  let previous = ''
  let previousEnd = 0
  const tokens = /"(?:\\[\s\S]|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/g
  const preserved = text.replace(tokens, (token, offset: number) => {
    const amount = previous === '"amount"' && !token.startsWith('"') && /^\s*:\s*$/.test(text.slice(previousEnd, offset))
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

export function saveExpense(body: ExpenseValues | ExpenseDraft, id?: string) {
  return accountRequest<Expense>(id ? detailPath(id) : expensePath, {
    method: id ? 'PUT' : 'POST', body, parse: parseExpense, serialize: serializeExpense,
  })
}
