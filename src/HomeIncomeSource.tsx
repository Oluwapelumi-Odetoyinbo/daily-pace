import { useEffect, useId, useState, type ReactNode } from 'react'
import { failureMessage } from './auth/accountFlows'
import { accountRequest } from './auth/session'
import { planMoney } from './budgets/spendingPlanApi'
import { type Currency } from './expenses/expenseApi'
import { SkeletonBar, SkeletonSection } from './Skeleton'

export type IncomeSource = {
  incomeId: string
  label: string
  currency: Currency
  incomeAmount: string
  allocatedSpent: string
  remaining: string
  reserved?: string | null
  unallocated?: string | null
}
type SourcePage = { items: IncomeSource[]; pageSize: number | string; totalCount: number | string }

export function HomeIncomeSource({ sourceId, selected, summaryLoading, onSelect, action }: {
  sourceId: string
  selected?: IncomeSource
  summaryLoading: boolean
  onSelect: (id: string) => void
  action?: ReactNode
}) {
  const [sources, setSources] = useState<IncomeSource[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    setLoading(true)
    accountRequest<SourcePage>(`/api/incomes/sources?Page=${page}&PageSize=20`, {
      method: 'GET', signal: controller.signal,
    }).then(result => {
      if (controller.signal.aborted) return
      setSources(current => page === 1 ? result.items : [...new Map([...current, ...result.items].map(item => [item.incomeId, item])).values()])
      setHasMore(page * Number(result.pageSize) < Number(result.totalCount))
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failureMessage(failure))
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [page, retry])

  const selectId = useId()
  const options = selected && !sources.some(source => source.incomeId === selected.incomeId) ? [selected, ...sources] : sources
  return (
    <div className="dash-summary-source">
      <label htmlFor={selectId}>Income source</label>
      {action && <div className="dash-summary-source-action">{action}</div>}
      <select id={selectId} value={sourceId} onChange={event => onSelect(event.currentTarget.value)}>
        <option value="">Choose an income source</option>
        {sourceId && !options.some(source => source.incomeId === sourceId) && <option value={sourceId}>Selected income source</option>}
        {options.map(source => <option key={source.incomeId} value={source.incomeId}>{source.label} · {source.currency}</option>)}
      </select>
      {loading && (
        <SkeletonSection label="Loading income sources…">
          <SkeletonBar hero width="45%" height=".75rem" />
        </SkeletonSection>
      )}
      {error && <p role="alert">{error}{' '}<button className="dash-source-action" type="button" onClick={() => setRetry(value => value + 1)}>Retry sources</button></p>}
      {!loading && !error && !options.length && <p>No income sources yet.</p>}
      {hasMore && !error && <button className="dash-source-action" type="button" disabled={loading} onClick={() => {
        setLoading(true)
        setPage(value => value + 1)
      }}>Load more sources</button>}
      {sourceId && summaryLoading && !selected && <p role="status">Loading source balance…</p>}
      {selected && <dl className="dash-source-values">
        <div><dt>Received</dt><dd>{planMoney(selected.incomeAmount, selected.currency)}</dd></div>
        <div><dt>Spent from source</dt><dd>{planMoney(selected.allocatedSpent, selected.currency)}</dd></div>
        <div><dt>Source remaining</dt><dd>{planMoney(selected.remaining, selected.currency)}</dd></div>
        {selected.reserved != null && <div><dt>Reserved</dt><dd>{planMoney(selected.reserved, selected.currency)}</dd></div>}
        {selected.unallocated != null && <div><dt>Unallocated</dt><dd>{planMoney(selected.unallocated, selected.currency)}</dd></div>}
      </dl>}
    </div>
  )
}
