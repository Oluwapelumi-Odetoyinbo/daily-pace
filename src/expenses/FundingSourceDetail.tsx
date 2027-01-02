import { useEffect, useId, useRef, useState } from 'react'
import { ApiError } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import { planDate, planMoney } from '../budgets/spendingPlanApi'
import type { Currency } from './expenseApi'
import { minorUnits, readFundingSource, type FundingBalance, type FundingSource } from './fundingApi'
import { readIncomeSource } from './expenseSources'
import { SkeletonBar, SkeletonSection } from '../Skeleton'

type Segment = { key: string; label: string; amount: string }

export function AllocationBar({ segments, currency }: { segments: Segment[]; currency: Currency }) {
  const units = segments.map(segment => {
    const value = minorUnits(segment.amount)
    return value > 0n ? value : 0n
  })
  const total = units.reduce((sum, value) => sum + value, 0n)
  return (
    <div className="funding-allocation">
      {total > 0n && (
        <div className="funding-bar" aria-hidden="true">
          {segments.map((segment, index) => units[index] > 0n && (
            <span key={segment.key} data-segment={segment.key}
              style={{ flexGrow: Number(units[index] * 10000n / total) }} />
          ))}
        </div>
      )}
      <dl>
        {segments.map(segment => (
          <div key={segment.key}>
            <dt><span className="funding-dot" data-segment={segment.key} aria-hidden="true" />{segment.label}</dt>
            <dd data-negative={minorUnits(segment.amount) < 0n || undefined}>{planMoney(segment.amount, currency)}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

export function FundingSourceDetail({ source, revision = 0, onClose, onViewLinkedExpenses }: {
  source: FundingSource
  revision?: number
  onClose: () => void
  onViewLinkedExpenses?: (incomeId: string) => void
}) {
  const [detail, setDetail] = useState<FundingBalance>()
  const [expenseCount, setExpenseCount] = useState<number>()
  const [error, setError] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [retry, setRetry] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    setNotFound(false)
    setDetail(undefined)
    setExpenseCount(undefined)
    readFundingSource(source, controller.signal).then(result => {
      if (!controller.signal.aborted) setDetail(result)
    }).catch(failure => {
      if (controller.signal.aborted) return
      if (failure instanceof ApiError && failure.status === 404) setNotFound(true)
      else setError(failureMessage(failure))
    })
    if (source.kind === 'income') {
      readIncomeSource(source.id, controller.signal).then(result => {
        if (!controller.signal.aborted) setExpenseCount(Number(result.expenseCount) || 0)
      }).catch(() => { /* count is supplementary; funding detail stands alone */ })
    }
    return () => controller.abort()
  }, [source, revision, retry])

  return (
    <dialog className="record-dialog funding-dialog" ref={dialog} aria-labelledby={title}
      onCancel={event => { event.preventDefault(); onClose() }}>
      <div className="funding-detail">
        {notFound ? <>
          <h2 id={title}>Funding source not found</h2>
          <p className="text-muted">This source may have been removed, or it belongs to another account.</p>
        </> : error ? <>
          <h2 id={title}>Funding source</h2>
          <p className="auth-error" role="alert">{error}{' '}
            <button type="button" className="auth-text-action" onClick={() => setRetry(value => value + 1)}>Retry</button>
          </p>
        </> : !detail ? (
          <SkeletonSection label="Loading funding source…" className="skeleton-stack">
            <SkeletonBar width="55%" height="1.1rem" radius=".45rem" />
            <SkeletonBar height="6.5rem" radius="1.1rem" />
            {[0, 1, 2].map(key => (
              <div className="skeleton-row-between" key={key}>
                <SkeletonBar width="8.5rem" height=".8rem" />
                <SkeletonBar width="5.5rem" height=".9rem" radius=".4rem" />
              </div>
            ))}
          </SkeletonSection>
        ) : <>
          <div className="funding-detail-head">
            <h2 id={title}>{detail.label}</h2>
            <p className="text-muted">
              {source.kind === 'income' ? 'Income' : 'Opening funds'} · {planDate(detail.effectiveOn)}
              {detail.archived ? ' · Archived' : ''}
            </p>
          </div>
          <div className="funding-hero">
            <p>Remaining</p>
            <strong>{planMoney(detail.remaining, detail.currency)}</strong>
            <span>of {planMoney(detail.amount, detail.currency)} recorded</span>
          </div>
          <AllocationBar currency={detail.currency} segments={[
            { key: 'spent', label: 'Spent', amount: detail.spent },
            { key: 'reserved', label: 'Reserved for budgets', amount: detail.reserved },
            { key: 'unallocated', label: 'Free to allocate', amount: detail.unallocated },
          ]} />
          {source.kind === 'income' && expenseCount != null && (
            <p className="text-muted">{expenseCount} linked {expenseCount === 1 ? 'expense' : 'expenses'}</p>
          )}
          {source.kind === 'income' && onViewLinkedExpenses && (
            <button type="button" className="welcome-action welcome-action-primary"
              onClick={() => onViewLinkedExpenses(source.id)}>
              View linked expenses
            </button>
          )}
        </>}
        <div className="expense-actions">
          <button type="button" className="auth-text-action" onClick={onClose}>Close</button>
        </div>
      </div>
    </dialog>
  )
}
