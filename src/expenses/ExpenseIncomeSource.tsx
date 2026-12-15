import { type ReactNode, useEffect, useState } from 'react'
import { failureMessage } from '../auth/accountFlows'
import { planMoney } from '../budgets/spendingPlanApi'
import { type Currency } from './expenseApi'
import { readExpenseSources, type ExpenseSource } from './expenseSources'

export function ExpenseIncomeSource({ currency, date, selectedId, selected, onSelect, error }: {
  currency: Currency
  date: string
  selectedId: string
  selected?: ExpenseSource
  onSelect: (source: ExpenseSource | null) => void
  error: ReactNode
}) {
  const [sources, setSources] = useState<ExpenseSource[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setListError('')
    readExpenseSources(currency, page, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setSources(current => page === 1 ? result.items : [...new Map([...current, ...result.items].map(item => [item.incomeId, item])).values()])
      setHasMore(page * Number(result.pageSize) < Number(result.totalCount))
    }).catch(failure => {
      if (!controller.signal.aborted) setListError(failureMessage(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [currency, page, retry])

  const eligible = sources.filter(source => source.currency === currency && date && source.incomeDate <= date)
  const selectedInList = eligible.some(source => source.incomeId === selectedId)
  return (
    <div className="expense-notes expense-source-field">
      <label>Income source (optional)
        <select value={selectedId} onChange={event => {
          const id = event.currentTarget.value
          if (!id) onSelect(null)
          else {
            const source = eligible.find(item => item.incomeId === id)
            if (source) onSelect(source)
          }
        }}>
          <option value="">No source</option>
          {selectedId && !selectedInList && (
            <option value={selectedId}>{selected?.label ?? 'Linked income source'}</option>
          )}
          {eligible.map(source => (
            <option key={source.incomeId} value={source.incomeId}>
              {source.label} · {source.incomeDate} · {planMoney(source.remaining, source.currency)} remaining
            </option>
          ))}
        </select>
      </label>
      {error}
      {loading && <p role="status">Loading income sources…</p>}
      {listError && <p className="auth-error" role="alert">{listError}{' '}
        <button type="button" className="auth-text-action" onClick={() => setRetry(value => value + 1)}>Retry sources</button>
      </p>}
      {!loading && !listError && !eligible.length && !hasMore && date && <p>No matching income sources for this date.</p>}
      {!date && <p>Choose an expense date to see eligible sources.</p>}
      {hasMore && !listError && <button type="button" className="auth-text-action" disabled={loading}
        onClick={() => { setLoading(true); setPage(value => value + 1) }}>Load more sources</button>}
    </div>
  )
}
