import { useEffect, useState } from 'react'
import { type Category } from '../CategoryPage'
import { failureMessage } from '../auth/accountFlows'
import { currencies, type Currency } from './expenseApi'
import { readExpenseSources, readIncomeSource, type ExpenseSource } from './expenseSources'
import { type RecordKind } from './recordApi'

type TransactionFilters = { Type: string; CategoryId: string; Currency: string; IncomeSourceId: string }

export function TransactionFilterOptions({ filters, categories }: {
  filters: TransactionFilters
  categories?: Category[]
}) {
  const [type, setType] = useState(filters.Type as RecordKind | '')
  const [categoryId, setCategoryId] = useState(filters.CategoryId)
  const [currency, setCurrency] = useState(filters.Currency as Currency | '')
  const [sourceId, setSourceId] = useState(filters.IncomeSourceId)
  const kinds: RecordKind[] = type ? [type] : ['income', 'expense']
  const allowsSource = type !== 'income' && !categories?.some(category => category.id === categoryId && category.type === 'income')

  return (
    <>
      <label>Transaction type
        <select name="Type" value={type} onChange={event => {
          const next = event.currentTarget.value as RecordKind | ''
          setType(next)
          if (next && !categories?.some(category => category.id === categoryId && category.type === next)) setCategoryId('')
          if (next === 'income') setSourceId('')
        }}>
          <option value="">All</option>
          <option value="income">Income</option>
          <option value="expense">Expenses</option>
        </select>
      </label>
      <label>Category
        <select name="CategoryId" value={categoryId} onChange={event => {
          const next = event.currentTarget.value
          setCategoryId(next)
          if (categories?.some(category => category.id === next && category.type === 'income')) setSourceId('')
        }}>
          <option value="">All categories</option>
          {kinds.map(kind => {
            const group = categories?.filter(category => category.type === kind)
            return group?.length ? (
              <optgroup key={kind} label={kind === 'income' ? 'Income' : 'Expenses'}>
                {group.map(category => (
                  <option key={category.id} value={category.id}>{category.name}{category.isArchived ? ' (archived)' : ''}</option>
                ))}
              </optgroup>
            ) : null
          })}
        </select>
      </label>
      <label>Currency
        <select name="Currency" value={currency} onChange={event => {
          setCurrency(event.currentTarget.value as Currency | '')
          setSourceId('')
        }}>
          <option value="">All currencies</option>
          {currencies.map(code => <option key={code}>{code}</option>)}
        </select>
      </label>
      {allowsSource && <TransactionSourceFilter key={currency} currency={currency} sourceId={sourceId} onChange={setSourceId} />}
    </>
  )
}

function TransactionSourceFilter({ currency, sourceId, onChange }: {
  currency: Currency | ''
  sourceId: string
  onChange: (id: string) => void
}) {
  const [sources, setSources] = useState<ExpenseSource[]>([])
  const [savedSource, setSavedSource] = useState<ExpenseSource>()
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)
  const selectedInPage = sources.some(source => source.incomeId === sourceId)

  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setError('')
    readExpenseSources(currency, page, controller.signal).then(result => {
      if (controller.signal.aborted) return
      setSources(current => page === 1 ? result.items : [...new Map([...current, ...result.items].map(source => [source.incomeId, source])).values()])
      setHasMore(page * Number(result.pageSize) < Number(result.totalCount))
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failureMessage(failure))
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [currency, page, retry])

  useEffect(() => {
    if (!sourceId || selectedInPage) return
    const controller = new AbortController()
    void readIncomeSource(sourceId, controller.signal).then(source => {
      if (!controller.signal.aborted) setSavedSource(source)
    }).catch(() => { /* The applied ID can still be cleared if the source is unavailable. */ })
    return () => controller.abort()
  }, [sourceId, selectedInPage])

  return (
    <div className="expense-notes expense-source-field">
      <label>Expenses allocated to
        <select name="IncomeSourceId" value={sourceId} onChange={event => onChange(event.currentTarget.value)}>
          <option value="">Any or no income source</option>
          {sourceId && !selectedInPage && <option value={sourceId}>
            {savedSource?.incomeId === sourceId ? savedSource.label : 'Selected income source'}
          </option>}
          {sources.map(source => <option key={source.incomeId} value={source.incomeId}>
            {source.label} · {source.currency} · {source.incomeDate}
          </option>)}
        </select>
      </label>
      {loading && <p role="status">Loading income sources…</p>}
      {error && <p role="alert" className="auth-error">{error}{' '}
        <button type="button" className="auth-text-action" onClick={() => setRetry(value => value + 1)}>Retry sources</button>
      </p>}
      {hasMore && !error && <button type="button" className="auth-text-action" disabled={loading}
        onClick={() => { setLoading(true); setPage(value => value + 1) }}>Load more sources</button>}
    </div>
  )
}
