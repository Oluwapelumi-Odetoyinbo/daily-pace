import { useEffect, useState } from 'react'
import { accountRequest } from '../auth/session'
import { budgetsPath, planMoney, type BudgetPage } from '../budgets/spendingPlanApi'
import { type Currency } from './expenseApi'
import { readExpenseSources } from './expenseSources'
import { minorUnits, type FundingOption, readOpeningFunds } from './fundingApi'

const optionKey = (option: FundingOption) => `${option.field}:${option.id}`
export function FundingPicker({ currency, date, budgetCreation = false, value, onChange, onOpenIncome, onRecordIncome }: {
  currency: Currency
  date: string
  budgetCreation?: boolean
  value?: FundingOption | null
  onChange: (option: FundingOption | null) => void
  onOpenIncome?: () => void
  onRecordIncome?: () => void
}) {
  const [options, setOptions] = useState<FundingOption[]>([])
  const [page, setPage] = useState(1)
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [retry, setRetry] = useState(0)
  const month = date.slice(0, 7)

  useEffect(() => {
    if (!month) return
    const controller = new AbortController()
    const { signal } = controller
    const query = new URLSearchParams({ Month: month, Currency: currency, Page: String(page), PageSize: '20' })
    setLoading(true)
    const requests: Promise<{ items: FundingOption[]; pageSize: number | string; totalCount: number | string }>[] = [
      readExpenseSources(currency, page, signal).then(result => ({
        ...result,
        items: result.items.map(row => ({
          field: 'incomeSourceId' as const, id: row.incomeId, source: { kind: 'income', id: row.incomeId },
          label: row.label, currency: row.currency, effectiveOn: row.incomeDate, available: row.unallocated ?? undefined,
        })),
      })),
      readOpeningFunds(page, signal).then(result => ({
        ...result,
        items: result.items.filter(row => !row.archived && row.currency === currency).map(row => ({
          field: 'openingFundsId' as const, id: row.source.id, source: row.source,
          label: row.label, currency: row.currency, effectiveOn: row.effectiveOn, available: row.unallocated,
        })),
      })),
    ]
    if (!budgetCreation) requests.push(accountRequest<BudgetPage>(`${budgetsPath}?${query}`, { method: 'GET', signal }).then(result => ({
      ...result,
      items: result.items.filter(row => row.funding && !row.archivedOn).map(row => ({
        field: 'budgetId' as const, id: row.id, label: row.name ?? 'Funded budget', currency: row.currency,
        effectiveOn: row.effectiveOn, month: row.month.slice(0, 7), available: row.remaining,
      })),
    })))
    void Promise.allSettled(requests).then(results => {
      if (signal.aborted) return
      const loaded = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
      setOptions(previous => [...new Map([...(page === 1 ? [] : previous), ...loaded.flatMap(result => result.items)]
        .map(option => [optionKey(option), option])).values()])
      setFailed(loaded.length !== results.length)
      setHasMore(loaded.some(result => page * Number(result.pageSize) < Number(result.totalCount)))
      setLoading(false)
    })
    return () => controller.abort()
  }, [budgetCreation, currency, month, page, retry])

  const eligible = options.filter(option => option.currency === currency && date
    && (!option.effectiveOn || option.effectiveOn <= date) && (!option.month || option.month === month))
  const budgets = eligible.filter(option => option.field === 'budgetId')
  const incomeSources = eligible.filter(option => option.field === 'incomeSourceId')
  const openingSources = eligible.filter(option => option.field === 'openingFundsId')
  const selectedKey = value ? optionKey(value) : ''

  const recordIncome = onRecordIncome ?? onOpenIncome
  const emptyActions = budgetCreation && !loading && !failed && !hasMore && !eligible.length && date && (
    <div className="funding-empty-actions">
      {recordIncome && <button type="button" className="auth-text-action" onClick={recordIncome}>Record income</button>}
      {onOpenIncome && <button type="button" className="auth-text-action" onClick={onOpenIncome}>Add existing funds</button>}
    </div>
  )

  if (budgetCreation) {
    return (
      <div className="expense-notes expense-source-field">
        <label>Funding source
          <select required value={selectedKey} onChange={event => {
            onChange(eligible.find(option => optionKey(option) === event.currentTarget.value) ?? null)
          }}>
            <option value="">Choose a funding source</option>
            {value && !eligible.some(option => optionKey(option) === selectedKey) && <option value={selectedKey}>{value.label}</option>}
            {eligible.filter(option => option.field !== 'budgetId').map(option => (
              <option key={optionKey(option)} value={optionKey(option)}>
                {option.label}{option.available != null ? ` · ${planMoney(option.available, option.currency)} unallocated` : ''}
              </option>
            ))}
          </select>
        </label>
        {!date ? <p>Select a month to see eligible funding sources.</p> : loading ? <p role="status">Loading funding sources…</p> : null}
        {failed && <p role="alert">Funding sources couldn’t load.{' '}
          <button type="button" className="auth-text-action" onClick={() => setRetry(value => value + 1)}>Retry</button>
        </p>}
        {!loading && !failed && !hasMore && !eligible.length && date && <>
          <p>No eligible income or opening funds for this currency and date.</p>
          {emptyActions}
        </>}
        {hasMore && !failed && <button type="button" className="auth-text-action" disabled={loading}
          onClick={() => { setLoading(true); setPage(value => value + 1) }}>Load more sources</button>}
      </div>
    )
  }

  return (
    <label className="expense-pay-from-field">Pay from
      <select value={selectedKey} onChange={event => {
        const id = event.currentTarget.value
        onChange(id ? eligible.find(option => optionKey(option) === id) ?? value ?? null : null)
      }}>
        <option value="">Just record the expense</option>
        {value && !eligible.some(option => optionKey(option) === selectedKey) && (
          <option value={selectedKey}>{value.label}</option>
        )}
        {budgets.length > 0 && <optgroup label="Budget">
          {budgets.map(option => (
            <option key={optionKey(option)} value={optionKey(option)}>
              {option.label} · {planMoney(option.available ?? '0', option.currency)} left
            </option>
          ))}
        </optgroup>}
        {incomeSources.length > 0 && <optgroup label="Direct — income">
          {incomeSources.map(option => (
            <option key={optionKey(option)} value={optionKey(option)}>
              {option.label} · {planMoney(option.available ?? '0', option.currency)} unallocated
            </option>
          ))}
        </optgroup>}
        {openingSources.length > 0 && <optgroup label="Direct — opening funds">
          {openingSources.map(option => (
            <option key={optionKey(option)} value={optionKey(option)}>
              {option.label} · {planMoney(option.available ?? '0', option.currency)} unallocated
            </option>
          ))}
        </optgroup>}
      </select>
      {!date && <span className="expense-pay-from-hint">Choose an expense date to see funding options.</span>}
      {date && loading && <span className="expense-pay-from-hint" role="status">Loading…</span>}
      {failed && <span className="expense-pay-from-hint" role="alert">Couldn’t load all options.{' '}
        <button type="button" className="auth-text-action" onClick={() => setRetry(n => n + 1)}>Retry</button>
      </span>}
      {date && !loading && !failed && !hasMore && budgets.length === 0 && incomeSources.length === 0 && openingSources.length === 0 && (
        <span className="expense-pay-from-hint">No budget or source for this date. You can still save without choosing one.</span>
      )}
      {hasMore && !failed && <button type="button" className="auth-text-action" disabled={loading}
        onClick={() => { setLoading(true); setPage(page => page + 1) }}>Load more</button>}
    </label>
  )
}

export function exceedsFunding(amount: string, available?: string) {
  return available != null && minorUnits(amount) > minorUnits(available)
}