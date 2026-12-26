import { accountRequest } from '../auth/session'
import { parseExpense } from './expenseApi'
import { type FinanceRecord, type RecordKind, type RecordPage } from './recordApi'

export type HistoryRecord = Pick<FinanceRecord,
  'id' | 'kind' | 'amount' | 'currency' | 'recordDate' | 'description' | 'label' | 'sourceName' | 'incomeSourceId' | 'funding'
> & {
  category: FinanceRecord['category'] & { icon?: string; color?: string }
  incomeSourceLabel?: string | null
}
type Transaction = Omit<HistoryRecord, 'recordDate' | 'kind'> & { type: RecordKind; transactionDate: string }

export async function readTransactions(query: string, signal: AbortSignal): Promise<RecordPage<HistoryRecord>> {
  const page = await accountRequest<RecordPage<Transaction>>(`/api/transactions?${query}`, {
    method: 'GET', signal, parse: parseExpense,
  })
  return {
    ...page,
    items: page.items.map(({ type, transactionDate, ...item }) => ({ ...item, kind: type, recordDate: transactionDate })),
  }
}
