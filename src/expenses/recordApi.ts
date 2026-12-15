import { accountRequest } from '../auth/session'
import { parseExpense, serializeExpense, type Expense, type ExpenseDraft, type ExpensePage, type ExpenseValues } from './expenseApi'

export type RecordKind = 'expense' | 'income'
export type RecordValues = Omit<ExpenseValues, 'expenseDate'> & { recordDate: string; sourceName?: string | null }
export type RecordDraft = RecordValues & Pick<ExpenseDraft, 'clientSubmissionId' | 'currency'>
export type FinanceRecord = Omit<Expense, 'expenseDate'> & { kind: RecordKind; recordDate: string; sourceName?: string | null; label?: string | null }
type WireRecord = Omit<FinanceRecord, 'recordDate' | 'kind'> & { incomeDate?: string; expenseDate?: string }
export type RecordPage<T = FinanceRecord> = Omit<ExpensePage, 'items'> & { items: T[] }

export const recordsPath = (kind: RecordKind) => kind === 'income' ? '/api/incomes' : '/api/expenses'
export const recordPath = (kind: RecordKind, id: string) => `${recordsPath(kind)}/${encodeURIComponent(id)}`

function normalize({ incomeDate, expenseDate, ...record }: WireRecord, kind: RecordKind): FinanceRecord {
  const recordDate = kind === 'income' ? incomeDate : expenseDate
  if (!recordDate) throw new Error('Missing record date')
  return { ...record, kind, recordDate }
}

export async function readRecords(kind: RecordKind, query: URLSearchParams, signal: AbortSignal): Promise<RecordPage> {
  const page = await accountRequest<Omit<ExpensePage, 'items'> & { items: WireRecord[] }>(
    `${recordsPath(kind)}?${query}`, { method: 'GET', signal, parse: parseExpense },
  )
  return { ...page, items: page.items.map(record => normalize(record, kind)) }
}

export async function readRecord(kind: RecordKind, id: string) {
  return normalize(await accountRequest<WireRecord>(recordPath(kind, id), { method: 'GET', parse: parseExpense }), kind)
}

export async function saveRecord(kind: RecordKind, { recordDate, ...fields }: RecordValues | RecordDraft, id?: string) {
  const body = { ...fields, [kind === 'income' ? 'incomeDate' : 'expenseDate']: recordDate }
  return normalize(await accountRequest<WireRecord>(id ? recordPath(kind, id) : recordsPath(kind), {
    method: id ? 'PUT' : 'POST', body, parse: parseExpense, serialize: serializeExpense,
  }), kind)
}
