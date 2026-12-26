import { useEffect, useState } from 'react'
import { failureMessage } from '../auth/accountFlows'
import { planMoney } from '../budgets/spendingPlanApi'
import { readIncomeSource, type IncomeSourceSummary } from './expenseSources'
import { SkeletonBar, SkeletonSection } from '../Skeleton'

export function IncomeSourceDetails({ id }: { id: string }) {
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
          <div><dt>Linked spending</dt><dd>{planMoney(summary.allocatedSpent, summary.currency)}</dd></div>
          <div><dt>Tracked remaining</dt><dd>{planMoney(summary.remaining, summary.currency)}</dd></div>
          {summary.reserved != null && <div><dt>Reserved</dt><dd>{planMoney(summary.reserved, summary.currency)}</dd></div>}
          {summary.unallocated != null && <div><dt>Unallocated</dt><dd>{planMoney(summary.unallocated, summary.currency)}</dd></div>}
        </dl>
      </>}
    </section>
  )
}
