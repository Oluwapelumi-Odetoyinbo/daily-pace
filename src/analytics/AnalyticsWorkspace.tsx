import { ArrowDownLeft, ArrowUpRight, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type ComponentProps } from 'react'
import { Bar, BarChart, CartesianGrid, ReferenceLine, XAxis, YAxis } from 'recharts'
import {
  ChartContainer, ChartLegend, ChartLegendContent, ChartTooltip, ChartTooltipContent,
  type ChartConfig,
} from '../components/ui/chart'
import { failureMessage } from '../auth/accountFlows'
import { accountRequest, ApiError } from '../auth/session'
import { CategoryIcon } from '../CategoryPage'
import { calendarToday, currencies, formatExpenseAmount, type Currency } from '../expenses/expenseApi'
import { SkeletonBar, SkeletonSection } from '../Skeleton'
import {
  formatSignedAmount, minorUnits, readCategoryBreakdown, readFinanceSummary, readFinanceTrends,
  type AnalyticsFilters, type CategoryBreakdown, type CategoryType,
  type FinanceSummary, type FinanceTrends, type TrendInterval, type TrendItem,
} from './analyticsApi'
import './analytics.css'

export type AnalyticsDrillDown = AnalyticsFilters & { categoryId: string; type: CategoryType }

type Preset = 'month' | 'last30' | 'last3months' | 'year' | 'custom'
const presets: { id: Preset; label: string }[] = [
  { id: 'month', label: 'This month' },
  { id: 'last30', label: 'Last 30 days' },
  { id: 'last3months', label: 'Last 3 months' },
  { id: 'year', label: 'This year' },
  { id: 'custom', label: 'Custom' },
]

function shiftDays(date: string, days: number) {
  const [year, month, day] = date.split('-').map(Number)
  const shifted = new Date(Date.UTC(year, month - 1, day + days))
  return shifted.toISOString().slice(0, 10)
}

function shiftMonths(date: string, months: number) {
  const [year, month, day] = date.split('-').map(Number)
  const target = new Date(Date.UTC(year, month - 1 + months, 1))
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate()
  target.setUTCDate(Math.min(day, lastDay))
  return target.toISOString().slice(0, 10)
}

function presetRange(preset: Preset, today: string) {
  switch (preset) {
    case 'last30': return { from: shiftDays(today, -29), to: today }
    case 'last3months': return { from: shiftDays(shiftMonths(today, -3), 1), to: today }
    case 'year': return { from: `${today.slice(0, 4)}-01-01`, to: today }
    default: return { from: `${today.slice(0, 7)}-01`, to: today }
  }
}

function rangeDays(from: string, to: string) {
  const parse = (date: string) => {
    const [year, month, day] = date.split('-').map(Number)
    return Date.UTC(year, month - 1, day)
  }
  return Math.round((parse(to) - parse(from)) / 86_400_000) + 1
}

function formatDate(date: string, withYear = false) {
  const [year, month, day] = date.split('-').map(Number)
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' as const } : {}), timeZone: 'UTC',
  }).format(Date.UTC(year, month - 1, day))
}

function periodLabel(item: TrendItem, interval: TrendInterval) {
  if (interval === 'month') {
    const [year, month] = item.periodStart.split('-').map(Number)
    return new Intl.DateTimeFormat('en-GB', { month: 'short', timeZone: 'UTC' })
      .format(Date.UTC(year, month - 1, 1))
  }
  return formatDate(item.periodStart)
}

function periodRange(item: TrendItem) {
  return item.periodStart === item.periodEnd
    ? formatDate(item.periodStart, true)
    : `${formatDate(item.periodStart)} – ${formatDate(item.periodEnd, true)}`
}

const trendsChartConfig = {
  income: { label: 'Income', color: 'var(--chart-1)' },
  expenses: { label: 'Expenses', color: 'var(--chart-2)' },
} satisfies ChartConfig

type TrendDatum = TrendItem & {
  label: string
  range: string
  // Plot scale only, from exact minor units; every displayed figure
  // comes from the original decimal strings on the item.
  income: number
  expenses: number
}

function compactAxisAmount(value: number, currency: Currency) {
  const symbol = new Intl.NumberFormat('en-NG', { style: 'currency', currency })
    .formatToParts(0).find(part => part.type === 'currency')?.value ?? currency
  const absolute = Math.abs(value)
  const compact = absolute >= 1_000_000
    ? `${trimZeroes(absolute / 1_000_000)}m`
    : absolute >= 1_000
      ? `${trimZeroes(absolute / 1_000)}k`
      : `${Math.round(absolute)}`
  return `${value < 0 ? '−' : ''}${symbol}${compact}`
}

function trimZeroes(value: number) {
  return value.toFixed(1).replace(/\.0$/, '')
}

function readError(failure: unknown) {
  if (failure instanceof ApiError && failure.status === 429 && failure.retryAfter) {
    return `Too many requests. Wait ${failure.retryAfter} seconds before trying again.`
  }
  return failureMessage(failure, 'Those filters could not be read. Check the dates and currency.')
}

type Preferences = { currency: Currency; timezone: string }

export function AnalyticsWorkspace({ visible, financeRevision, onDrillDown }: {
  visible: boolean
  financeRevision: number
  onDrillDown: (request: AnalyticsDrillDown) => void
}) {
  const [preferences, setPreferences] = useState<Preferences>()
  const [preset, setPreset] = useState<Preset>('month')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [currency, setCurrency] = useState<Currency>()
  const [intervalChoice, setIntervalChoice] = useState<TrendInterval>('day')
  const [categoryType, setCategoryType] = useState<CategoryType>('expense')
  const [summary, setSummary] = useState<FinanceSummary>()
  const [trends, setTrends] = useState<FinanceTrends>()
  const [categories, setCategories] = useState<CategoryBreakdown>()
  const [summaryError, setSummaryError] = useState('')
  const [trendsError, setTrendsError] = useState('')
  const [categoriesError, setCategoriesError] = useState('')
  const [loading, setLoading] = useState(false)
  const [categoriesLoading, setCategoriesLoading] = useState(false)
  const [retry, setRetry] = useState(0)
  const [selectedPeriod, setSelectedPeriod] = useState('')
  const preferencesStarted = useRef(false)

  const timezone = preferences?.timezone ?? Intl.DateTimeFormat().resolvedOptions().timeZone
  const today = calendarToday(timezone)
  const range = preset === 'custom'
    ? { from: customFrom || presetRange('month', today).from, to: customTo || today }
    : presetRange(preset, today)
  const days = range.from && range.to ? rangeDays(range.from, range.to) : 0
  const rangeError = !range.from || !range.to
    ? 'Choose both dates.'
    : range.from > range.to
      ? 'The start date must be on or before the end date.'
      : days > 731
        ? 'Choose a range of 731 days or less.'
        : ''
  const interval: TrendInterval = days > 366 ? 'month' : intervalChoice
  const filters: AnalyticsFilters | undefined = currency && !rangeError
    ? { from: range.from, to: range.to, currency }
    : undefined
  const filterKey = filters ? `${filters.from}|${filters.to}|${filters.currency}` : ''

  useEffect(() => {
    if (!visible || preferencesStarted.current) return
    preferencesStarted.current = true
    const controller = new AbortController()
    accountRequest<Preferences>('/api/users/me/preferences', { method: 'GET', signal: controller.signal })
      .then(saved => {
        if (controller.signal.aborted) return
        setPreferences(saved)
        setCurrency(current => current ?? (currencies.includes(saved.currency) ? saved.currency : 'NGN'))
      })
      .catch(() => {
        // Analytics still works with explicit filters; the account
        // preference only seeds the defaults.
        if (!controller.signal.aborted) setCurrency(current => current ?? 'NGN')
      })
    return () => controller.abort()
  }, [visible])

  useEffect(() => {
    if (!visible || !filters) return
    const controller = new AbortController()
    setLoading(true)
    setSummaryError('')
    setTrendsError('')
    readFinanceSummary(filters, controller.signal)
      .then(data => { if (!controller.signal.aborted) setSummary(data) })
      .catch(failure => { if (!controller.signal.aborted) setSummaryError(readError(failure)) })
    readFinanceTrends(filters, interval, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return
        setTrends(data)
        setSelectedPeriod(data.items.at(-1)?.periodStart ?? '')
      })
      .catch(failure => { if (!controller.signal.aborted) setTrendsError(readError(failure)) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
    // filterKey/interval carry the filter values; filters identity changes per render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, filterKey, interval, financeRevision, retry])

  useEffect(() => {
    if (!visible || !filters) return
    const controller = new AbortController()
    setCategoriesLoading(true)
    setCategoriesError('')
    readCategoryBreakdown(filters, categoryType, controller.signal)
      .then(data => { if (!controller.signal.aborted) setCategories(data) })
      .catch(failure => { if (!controller.signal.aborted) setCategoriesError(readError(failure)) })
      .finally(() => { if (!controller.signal.aborted) setCategoriesLoading(false) })
    return () => controller.abort()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, filterKey, categoryType, financeRevision, retry])

  if (!visible) return null

  const retryAll = () => setRetry(value => value + 1)
  const busy = loading || categoriesLoading || !currency

  return (
    <section className="analytics" aria-labelledby="dash-page-title" aria-busy={busy || undefined}>
      <div className="analytics-filters">
        <div className="analytics-presets" role="group" aria-label="Date range">
          {presets.map(option => (
            <button key={option.id} type="button" aria-pressed={preset === option.id}
              onClick={() => {
                if (option.id === 'custom' && preset !== 'custom') {
                  setCustomFrom(range.from)
                  setCustomTo(range.to)
                }
                setPreset(option.id)
              }}>
              {option.label}
            </button>
          ))}
        </div>
        <div className="analytics-filter-row">
          {preset === 'custom' && (
            <>
              <label>From
                <input type="date" value={range.from} max={range.to || undefined}
                  onChange={event => setCustomFrom(event.currentTarget.value)} />
              </label>
              <label>To
                <input type="date" value={range.to} min={range.from || undefined}
                  onChange={event => setCustomTo(event.currentTarget.value)} />
              </label>
            </>
          )}
        </div>
        <p className="analytics-range" role={rangeError ? 'alert' : undefined}>
          {rangeError || `${formatDate(range.from, true)} – ${formatDate(range.to, true)}${currency ? ` · ${currency}` : ''}`}
          {!rangeError && summary?.otherCurrenciesPresent
            ? ' · Other currencies recorded too' : ''}
        </p>
      </div>

      <SummaryCard summary={summary} error={summaryError} loading={busy} onRetry={retryAll} />

      <div className="analytics-grid">
        <TrendsCard trends={trends} error={trendsError} loading={busy} interval={interval}
          intervalLocked={days > 366} onIntervalChange={setIntervalChoice}
          selectedPeriod={selectedPeriod} onSelectPeriod={setSelectedPeriod} onRetry={retryAll} />
        <CategoriesCard categories={categories} error={categoriesError} loading={categoriesLoading || !currency}
          type={categoryType} onTypeChange={setCategoryType} onRetry={retryAll}
          onDrillDown={categoryId => {
            if (filters) onDrillDown({ ...filters, categoryId, type: categoryType })
          }} />
      </div>
    </section>
  )
}

function CardError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <p className="analytics-error" role="alert">
      {message}{' '}
      <button type="button" className="auth-text-action" onClick={onRetry}>Retry</button>
    </p>
  )
}

function SummaryCard({ summary, error, loading, onRetry }: {
  summary?: FinanceSummary
  error: string
  loading: boolean
  onRetry: () => void
}) {
  if (error && !summary) {
    return <article className="analytics-card"><CardError message={error} onRetry={onRetry} /></article>
  }
  if (!summary) {
    return (
      <article className="analytics-card">
        <SkeletonSection label="Loading recorded totals">
          <SkeletonBar width="8rem" height="0.9rem" />
          <SkeletonBar width="55%" height="2.4rem" radius="0.65rem" style={{ marginTop: '0.6rem' }} />
          <div className="analytics-summary-tiles">
            <SkeletonBar height="4.5rem" radius="1rem" />
            <SkeletonBar height="4.5rem" radius="1rem" />
          </div>
        </SkeletonSection>
      </article>
    )
  }
  const net = minorUnits(summary.netRecordedAmount)
  const empty = Number(summary.incomeCount) === 0 && Number(summary.expenseCount) === 0
  return (
    <article className="analytics-card" data-refreshing={loading || undefined}>
      <p className="analytics-card-label">Recorded net</p>
      <p className="analytics-net" data-negative={net < 0n || undefined}>
        {formatSignedAmount(summary.netRecordedAmount, summary.currency)}
      </p>
      <p className="analytics-note">
        {empty
          ? 'No recorded income or expenses in this period.'
          : 'Income minus expenses you recorded. Not a wallet balance.'}
      </p>
      {error && <CardError message={error} onRetry={onRetry} />}
      <div className="analytics-summary-tiles">
        <div>
          <p><ArrowDownLeft size={16} aria-hidden="true" /> Income</p>
          <strong>{formatExpenseAmount(summary.totalIncome, summary.currency)}</strong>
          <span>{Number(summary.incomeCount)} {Number(summary.incomeCount) === 1 ? 'entry' : 'entries'}</span>
        </div>
        <div>
          <p><ArrowUpRight size={16} aria-hidden="true" /> Expenses</p>
          <strong>{formatExpenseAmount(summary.totalExpenses, summary.currency)}</strong>
          <span>{Number(summary.expenseCount)} {Number(summary.expenseCount) === 1 ? 'entry' : 'entries'}</span>
        </div>
      </div>
    </article>
  )
}

// Recharts hands the legend payload back in reverse series order;
// flip it so Income reads before Expenses.
function TrendsLegendContent(props: ComponentProps<typeof ChartLegendContent>) {
  const payload = props.payload ? [...props.payload].reverse() : props.payload
  return <ChartLegendContent {...props} payload={payload} className="analytics-chart-legend" />
}

function TrendsCard({ trends, error, loading, interval, intervalLocked, onIntervalChange, selectedPeriod, onSelectPeriod, onRetry }: {
  trends?: FinanceTrends
  error: string
  loading: boolean
  interval: TrendInterval
  intervalLocked: boolean
  onIntervalChange: (interval: TrendInterval) => void
  selectedPeriod: string
  onSelectPeriod: (periodStart: string) => void
  onRetry: () => void
}) {
  const items = trends?.items ?? []
  const selected = items.find(item => item.periodStart === selectedPeriod) ?? items.at(-1)
  const data = useMemo<TrendDatum[]>(() => items.map(item => ({
    ...item,
    label: periodLabel(item, interval),
    range: periodRange(item),
    income: Number(minorUnits(item.totalIncome)) / 100,
    expenses: Number(minorUnits(item.totalExpenses)) / 100,
  })), [items, interval])
  const allZero = data.every(item => item.income === 0 && item.expenses === 0)

  return (
    <article className="analytics-card" data-refreshing={loading && trends ? true : undefined}>
      <div className="analytics-card-head">
        <h2>Income vs expenses</h2>
        <div className="analytics-segmented" role="group" aria-label="Trend interval">
          <button type="button" aria-pressed={interval === 'day'} disabled={intervalLocked}
            onClick={() => onIntervalChange('day')}>Daily</button>
          <button type="button" aria-pressed={interval === 'month'}
            onClick={() => onIntervalChange('month')}>Monthly</button>
        </div>
      </div>
      {error && !trends ? <CardError message={error} onRetry={onRetry} />
        : !trends ? (
          <SkeletonSection label="Loading trends">
            <SkeletonBar height="9rem" radius="1rem" />
            <SkeletonBar width="70%" height="0.9rem" style={{ marginTop: '0.75rem' }} />
          </SkeletonSection>
        ) : (
          <>
            {error && <CardError message={error} onRetry={onRetry} />}
            <ChartContainer config={trendsChartConfig} className="analytics-chart"
              role="img"
              aria-label={`Bar chart of income and expenses by ${interval === 'day' ? 'day' : 'month'}`
                + (selected
                  ? `. Selected: ${periodRange(selected)}, income ${formatExpenseAmount(selected.totalIncome, trends.currency)}, `
                    + `expenses ${formatExpenseAmount(selected.totalExpenses, trends.currency)}, `
                    + `recorded net ${formatSignedAmount(selected.netRecordedAmount, trends.currency)}.`
                  : '.')}>
              <BarChart accessibilityLayer data={data}
                margin={{ top: 4, right: 4, left: 0, bottom: 0 }}
                barCategoryGap={data.length > 14 ? '12%' : '28%'}
                barGap={data.length > 14 ? 1 : 3}
                onClick={state => {
                  const index = state?.activeTooltipIndex
                  const datum = typeof index === 'number' ? data[index] : undefined
                  if (datum) onSelectPeriod(datum.periodStart)
                }}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tickMargin={8}
                  interval="preserveStartEnd" minTickGap={24} />
                <YAxis tickLine={false} axisLine={false} width={52} tickMargin={2}
                  domain={[0, allZero ? 1 : 'auto']}
                  tickFormatter={(value: number) => compactAxisAmount(value, trends.currency)} />
                <ChartTooltip cursor={{ fill: 'var(--dash-soft)' }}
                  content={<ChartTooltipContent
                    labelFormatter={(_label, payload) => {
                      const datum = payload?.[0]?.payload as TrendDatum | undefined
                      if (!datum) return null
                      const negative = minorUnits(datum.netRecordedAmount) < 0n
                      return (
                        <span className="analytics-tooltip-head">
                          {datum.range}
                          <span data-negative={negative || undefined}>
                            Net {formatSignedAmount(datum.netRecordedAmount, trends.currency)}
                          </span>
                        </span>
                      )
                    }}
                    formatter={(_value, name, item) => {
                      const datum = item.payload as TrendDatum
                      const isIncome = name === 'income'
                      return (
                        <span className="analytics-tooltip-row">
                          <span className="analytics-tooltip-swatch" aria-hidden="true"
                            style={{ background: isIncome ? 'var(--color-income)' : 'var(--color-expenses)' }} />
                          <span>{isIncome ? 'Income' : 'Expenses'}</span>
                          <strong>
                            {formatExpenseAmount(
                              isIncome ? datum.totalIncome : datum.totalExpenses, trends.currency)}
                          </strong>
                        </span>
                      )
                    }} />} />
                <ChartLegend verticalAlign="top" align="left"
                  content={<TrendsLegendContent />} />
                <ReferenceLine y={0} stroke="var(--dash-line)" />
                <Bar dataKey="income" fill="var(--color-income)" radius={[4, 4, 0, 0]} maxBarSize={18}
                  onClick={entry => {
                    const datum = entry?.payload as TrendDatum | undefined
                    if (datum) onSelectPeriod(datum.periodStart)
                  }} />
                <Bar dataKey="expenses" fill="var(--color-expenses)" radius={[4, 4, 0, 0]} maxBarSize={18}
                  onClick={entry => {
                    const datum = entry?.payload as TrendDatum | undefined
                    if (datum) onSelectPeriod(datum.periodStart)
                  }} />
              </BarChart>
            </ChartContainer>
            {selected && (
              <p className="analytics-period-detail" role="status">
                <strong>{periodRange(selected)}</strong>
                {' · In '}{formatExpenseAmount(selected.totalIncome, trends.currency)}
                {' · Out '}{formatExpenseAmount(selected.totalExpenses, trends.currency)}
                {' · Net '}
                <span data-negative={minorUnits(selected.netRecordedAmount) < 0n || undefined}>
                  {formatSignedAmount(selected.netRecordedAmount, trends.currency)}
                </span>
              </p>
            )}
            <details className="analytics-table">
              <summary>Chart data as a table</summary>
              <table>
                <thead><tr><th scope="col">Period</th><th scope="col">Income</th><th scope="col">Expenses</th><th scope="col">Net</th></tr></thead>
                <tbody>
                  {items.map(item => (
                    <tr key={item.periodStart}>
                      <th scope="row">{periodRange(item)}</th>
                      <td>{formatExpenseAmount(item.totalIncome, trends.currency)}</td>
                      <td>{formatExpenseAmount(item.totalExpenses, trends.currency)}</td>
                      <td>{formatSignedAmount(item.netRecordedAmount, trends.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
    </article>
  )
}

function CategoriesCard({ categories, error, loading, type, onTypeChange, onRetry, onDrillDown }: {
  categories?: CategoryBreakdown
  error: string
  loading: boolean
  type: CategoryType
  onTypeChange: (type: CategoryType) => void
  onRetry: () => void
  onDrillDown: (categoryId: string) => void
}) {
  return (
    <article className="analytics-card" data-refreshing={loading && categories ? true : undefined}>
      <div className="analytics-card-head">
        <h2>By category</h2>
        <div className="analytics-segmented" role="group" aria-label="Category type">
          <button type="button" aria-pressed={type === 'expense'} onClick={() => onTypeChange('expense')}>Expenses</button>
          <button type="button" aria-pressed={type === 'income'} onClick={() => onTypeChange('income')}>Income</button>
        </div>
      </div>
      {error && !categories ? <CardError message={error} onRetry={onRetry} />
        : !categories ? (
          <SkeletonSection label="Loading category breakdown">
            {[0, 1, 2].map(row => (
              <SkeletonBar key={row} height="3.25rem" radius="1rem" style={{ marginTop: row ? '0.6rem' : 0 }} />
            ))}
          </SkeletonSection>
        ) : (
          <>
            {error && <CardError message={error} onRetry={onRetry} />}
            {categories.items.length === 0 ? (
              <p className="analytics-empty">
                No {type === 'expense' ? 'expenses' : 'income'} recorded in this period.
              </p>
            ) : (
              <ul className="analytics-categories">
                {categories.items.map(item => {
                  const color = /^#[0-9a-f]{6}$/i.test(item.color) ? item.color : undefined
                  const percentage = Math.min(100, Math.max(0, Number(item.percentage) || 0))
                  const count = Number(item.transactionCount)
                  return (
                    <li key={item.categoryId}>
                      <button type="button" onClick={() => onDrillDown(item.categoryId)}
                        aria-label={`${item.name}, ${formatExpenseAmount(item.amount, categories.currency)}, `
                          + `${percentage}% of ${type}, ${count} ${count === 1 ? 'entry' : 'entries'}. View transactions.`}>
                        <span className="analytics-category-icon" aria-hidden="true"
                          style={color ? { background: `${color}26`, color } : undefined}>
                          <CategoryIcon icon={item.icon} size={18} />
                        </span>
                        <span className="analytics-category-main">
                          <span className="analytics-category-name">
                            {item.name}
                            {item.isArchived && <span className="analytics-archived">Archived</span>}
                          </span>
                          <span className="analytics-category-track" aria-hidden="true">
                            <span style={{ width: `${percentage}%`, background: color }} />
                          </span>
                          <span className="analytics-category-meta">
                            {percentage.toFixed(2).replace(/\.?0+$/, '')}% · {count} {count === 1 ? 'entry' : 'entries'}
                          </span>
                        </span>
                        <strong>{formatExpenseAmount(item.amount, categories.currency)}</strong>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
    </article>
  )
}
