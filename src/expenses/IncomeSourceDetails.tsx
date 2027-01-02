import { useEffect, useState } from 'react'
import { failureMessage } from '../auth/accountFlows'
import { planMoney } from '../budgets/spendingPlanApi'
import { readIncomeSource, type IncomeSourceSummary } from './expenseSources'
import { SkeletonBar, SkeletonSection } from '../Skeleton'
import { AllocationBar } from './FundingSourceDetail'

export function IncomeSourceDetails({ id, onViewLinkedExpenses }: { id: string; onViewLinkedExpenses?: (incomeId: string) => void }) {
  const [summary, setSummary] = useState<IncomeSourceSummary>()
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    setSummary(undefined)
    readIncomeSource(id, controller.signal).then(result => {
      if (!controller.signal.aborted) setSummary(result)
    }).catch(failure => {
      if (!controller.signal.aborted) setError(failureMessage(failure))
    })
    return () => controller.abort()
  }, [id, retry])

  return (
    <section className="income-source-summary" aria-label="Income source summary">
      {error ? <p className="auth-error" role="alert">Income source summary unavailable. {error}{' '}
        <button type="button" className="auth-text-action" onClick={() => setRetry(value => value + 1)}>Retry</button>
      </p> : !summary ? (
        <SkeletonSection label="Loading income source summary…" className="skeleton-stack">
          <SkeletonBar width="45%" height="1rem" radius=".45rem" />
          {[0, 1, 2].map(key => (
            <div className="skeleton-row-between" key={key}>
              <SkeletonBar width="8.5rem" height=".8rem" />
              <SkeletonBar width="5.5rem" height=".9rem" radius=".4rem" />
            </div>
          ))}
        </SkeletonSection>
      ) : <>
        <h3>{summary.label}</h3>
        <dl>
          <div><dt>Recorded income</dt><dd>{planMoney(summary.incomeAmount, summary.currency)}</dd></div>
          <div><dt>Remaining</dt><dd>{planMoney(summary.remaining, summary.currency)}</dd></div>
        </dl>
        <AllocationBar currency={summary.currency} segments={[
          { key: 'spent', label: 'Spent', amount: summary.allocatedSpent },
          ...(summary.reserved != null ? [{ key: 'reserved', label: 'Reserved for budgets', amount: summary.reserved }] : []),
          ...(summary.unallocated != null ? [{ key: 'unallocated', label: 'Free to allocate', amount: summary.unallocated }] : []),
        ]} />
        <p className="text-muted">{Number(summary.expenseCount) || 0} linked {Number(summary.expenseCount) === 1 ? 'expense' : 'expenses'}</p>
        {onViewLinkedExpenses && (
          <button type="button" className="auth-text-action" onClick={() => onViewLinkedExpenses(id)}>
            View linked expenses
          </button>
        )}
      </>}
    </section>
  )
}
