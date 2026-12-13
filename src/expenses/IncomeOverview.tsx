import { ArrowDownLeft, Layers } from 'lucide-react'
import { useEffect, useState } from 'react'
import emptyLedger from '../assets/income-empty-ledger.png'
import { type Currency, decimalAmount, formatExpenseAmount } from './expenseApi'
import { readRecords } from './recordApi'

type Month = { totals: [Currency, bigint][]; sources: number }

function formatted(cents: bigint, currency: Currency) {
  return formatExpenseAmount(`${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`, currency)
}

export function IncomeOverview({ today, currency, revision }: { today?: string; currency?: Currency; revision: number }) {
  const [month, setMonth] = useState<Month>()
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    if (!today || !currency) return
    const localDate = today
    const preferredCurrency = currency
    const controller = new AbortController()
    setMonth(undefined)
    setError(false)
    async function load() {
      const totals = new Map<Currency, bigint>()
      const sources = new Set<string>()
      const seen = new Set<string>()
      const query = new URLSearchParams({ From: localDate.slice(0, 7) + '-01', To: localDate, Page: '1', PageSize: '20' })
      let page = 1
      while (!controller.signal.aborted) {
        query.set('Page', String(page))
        const result = await readRecords('income', query, controller.signal)
        for (const record of result.items) {
          if (seen.has(record.id)) continue
          seen.add(record.id)
          const amount = decimalAmount(record.amount)
          if (!amount) throw new Error('Invalid income amount')
          totals.set(record.currency, (totals.get(record.currency) ?? 0n) + BigInt(amount.replace('.', '')))
          sources.add(record.category.id)
        }
        if (page >= Math.ceil(Number(result.totalCount) / Number(result.pageSize))) break
        if (!result.items.length) throw new Error('Incomplete income history')
        page += 1
      }
      if (!controller.signal.aborted) {
        setMonth({ totals: totals.size ? [...totals] : [[preferredCurrency, 0n]], sources: sources.size })
      }
    }
    void load().catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [today, currency, revision, retry])

  return (
    <div className="income-overview" aria-busy={!month && !error}>
      <section className="income-stat income-stat-total">
        <span className="income-stat-icon"><ArrowDownLeft size={21} aria-hidden="true" /></span>
        <div className="income-stat-content">
          <h2>Recorded this month</h2>
          {month?.totals.map(([code, cents]) => (
            <div className="income-stat-value" key={code}>
              <strong>{formatted(cents, code)}</strong>
              {month.totals.length > 1 && <span>{code}</span>}
            </div>
          ))}
          {error && <button className="auth-text-action" type="button" onClick={() => setRetry(value => value + 1)}>Retry monthly totals</button>}
          {!month && !error && <p className="text-muted">Loading…</p>}
        </div>
      </section>
      <section className="income-stat">
        <span className="income-stat-icon"><Layers size={21} aria-hidden="true" /></span>
        <div className="income-stat-content">
          <h2>Sources</h2>
          {month ? <strong>{month.sources}</strong> : <p className="text-muted">{error ? 'Unavailable' : 'Loading…'}</p>}
          <p className="text-muted">Income categories used this month</p>
        </div>
      </section>
      {month?.sources === 0 && (
        <section className="income-empty" aria-labelledby="income-empty-title">
          <img className="income-empty-art" src={emptyLedger} alt="" width={1536} height={1024} loading="lazy" decoding="async" />
          <h2 id="income-empty-title">No income recorded this month</h2>
          <p>Add your first income entry to start tracking what you’ve received.</p>
        </section>
      )}
    </div>
  )
}
