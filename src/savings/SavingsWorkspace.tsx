import { type FormEvent, useEffect, useRef, useState } from 'react'
import {
  Bell, CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Coins, PiggyBank, Plus, Target,
} from 'lucide-react'
import { ApiError } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import {
  calendarToday, currencies, decimalAmountFromInput, type Currency,
} from '../expenses/expenseApi'
import { planDate, planMoney, type RegionalPreferences } from '../budgets/spendingPlanApi'
import { usePlanDate } from '../budgets/usePlanDate'
import { accountRequest } from '../auth/session'
import {
  addMoneyAmounts, createSavingsPlan, formatProgressPercent, formatReminderTime, frequencyLabel,
  humaniseSavingsValue, isZeroMoney, progressPercentOf, readAllSavingsPlans, readSavingsCalendar,
  readSavingsContributions, readSavingsPlan, readSavingsSummary, recordSavingsContribution, savingsFrequencies,
  savingsKindLabels, savingsKindOf, savingsTypeWire, statusLabel, subtractMoneyAmounts,
  updateSavingsReminderTime,
  type SavingsCalendar, type SavingsContribution, type SavingsContributionDraft, type SavingsKind,
  type SavingsPlan, type SavingsPlanDraft, type SavingsReminder, type SavingsSummary,
} from './savingsApi'
import { SkeletonBar, SkeletonSection } from '../Skeleton'
import './savings.css'

type Screen =
  | { name: 'chooser' }
  | { name: 'category'; kind: SavingsKind }
  | { name: 'create'; kind: SavingsKind }
  | { name: 'detail'; kind: SavingsKind; planId: string; record?: boolean }

function SavingsPlanCardSkeleton() {
  return (
    <article className="savings-plan-card">
      <SkeletonBar width="45%" height="1.05rem" radius=".45rem" />
      <SkeletonBar width="62%" height=".8rem" />
      <SkeletonBar width="100%" height=".45rem" />
      <div className="savings-skeleton-figures">
        {[0, 1, 2].map(key => (
          <div key={key}>
            <SkeletonBar width="70%" height=".65rem" />
            <SkeletonBar width="90%" height=".95rem" radius=".4rem" style={{ marginTop: '.35rem' }} />
          </div>
        ))}
      </div>
      <SkeletonBar width="8.5rem" height="2.85rem" radius=".85rem" />
    </article>
  )
}

function SavingsCategorySkeleton() {
  return (
    <SkeletonSection label="Loading your savings plans…" className="savings-skeleton-category">
      <article className="savings-total-card">
        <SkeletonBar hero width="30%" height=".85rem" />
        <SkeletonBar hero width="55%" height="2.3rem" radius=".6rem" />
        <SkeletonBar hero width="42%" height=".8rem" />
      </article>
      <div className="savings-plan-list">
        <SavingsPlanCardSkeleton />
        <SavingsPlanCardSkeleton />
      </div>
    </SkeletonSection>
  )
}

function SavingsDetailSkeleton() {
  return (
    <SkeletonSection label="Loading savings plan…" className="savings-skeleton-detail">
      <article className="savings-detail-card">
        <SkeletonBar width="52%" height=".8rem" />
        <div className="savings-skeleton-figures">
          {[0, 1, 2].map(key => (
            <div key={key}>
              <SkeletonBar width="70%" height=".65rem" />
              <SkeletonBar width="90%" height="1.15rem" radius=".4rem" style={{ marginTop: '.35rem' }} />
            </div>
          ))}
        </div>
        <SkeletonBar width="100%" height=".45rem" />
        <SkeletonBar width="100%" height="2.85rem" radius=".85rem" />
      </article>
      <article className="savings-form-card">
        <SkeletonBar width="38%" height="1.05rem" radius=".45rem" />
        <SkeletonBar width="100%" height="2.85rem" radius=".85rem" />
        <SkeletonBar width="100%" height="2.85rem" radius=".85rem" />
      </article>
    </SkeletonSection>
  )
}

function SavingsHistorySkeleton() {
  return (
    <SkeletonSection label="Loading history…">
      <ul className="savings-history-list">
        {[0, 1, 2].map(key => (
          <li key={key}>
            <div>
              <SkeletonBar width="8rem" height=".95rem" radius=".4rem" />
              <SkeletonBar width="5.5rem" height=".7rem" style={{ marginTop: '.35rem' }} />
            </div>
            <SkeletonBar width="4.5rem" height=".95rem" radius=".4rem" />
          </li>
        ))}
      </ul>
    </SkeletonSection>
  )
}

function SavingsCalendarSkeleton({ firstWeekday, days }: { firstWeekday: number; days: number }) {
  return (
    <SkeletonSection label="Loading calendar…">
      <div className="savings-calendar-grid">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
          <span key={day} className="savings-calendar-weekday" aria-hidden="true">{day}</span>
        ))}
        {Array.from({ length: firstWeekday }, (_, index) => (
          <span key={`blank-${index}`} className="savings-calendar-blank" aria-hidden="true" />
        ))}
        {Array.from({ length: days }, (_, index) => (
          <span key={index} className="savings-calendar-day savings-skeleton-day">
            <SkeletonBar width="1.1rem" height=".8rem" radius=".35rem" />
            <SkeletonBar width=".45rem" height=".45rem" radius="50%" />
          </span>
        ))}
      </div>
    </SkeletonSection>
  )
}

function savingsFailure(failure: unknown, conflict: string): string {
  if (failure instanceof ApiError && failure.status === 429) {
    return failure.retryAfter
      ? `Too many attempts. Wait ${failure.retryAfter} seconds before trying again.`
      : 'Too many attempts. Wait before trying again.'
  }
  if (failure instanceof ApiError && failure.status === 404) {
    return 'This savings plan is unavailable. Refresh and try again.'
  }
  return failureMessage(failure, 'Check the savings details and try again.', conflict)
}

function serverFieldErrors(failure: unknown): Record<string, string[]> {
  if (!(failure instanceof ApiError) || failure.status !== 400) return {}
  return Object.fromEntries(
    Object.entries(failure.fields).map(([name, messages]) => [name.toLowerCase(), messages]),
  )
}

function FieldError({ errors, name }: { errors: Record<string, string[]>; name: string }) {
  return errors[name]?.length
    ? <span className="auth-error" role="alert">{errors[name].join(' ')}</span>
    : null
}

/**
 * Header state Savings reports to the dashboard shell, so the shell header
 * (back arrow + title + menu) is the only navigation chrome on every
 * Savings screen. `onBack: null` means the shell's default back behaviour
 * (to Home) applies, which is correct on the chooser.
 */
export type SavingsHeader = {
  title: string
  backLabel: string
  onBack: (() => void) | null
}

function ProgressBar({ plan }: { plan: SavingsPlan }) {
  const percent = progressPercentOf(plan)
  if (percent === undefined || !plan.targetAmount) return null
  const capped = Math.max(0, Math.min(100, percent))
  return (
    <div className="savings-progress">
      <div
        className="savings-progress-track" role="progressbar"
        aria-valuenow={Math.round(capped)} aria-valuemin={0} aria-valuemax={100}
        aria-label={`${formatProgressPercent(percent)} of target saved`}
      >
        <span style={{ width: `${capped}%` }} />
      </div>
      <span className="savings-progress-label">{formatProgressPercent(percent)}</span>
    </div>
  )
}

export function SavingsWorkspace({ visible, entryRequest, planRequest, onHeaderChange }: {
  visible: boolean
  entryRequest: number
  /** Open a specific plan (e.g. from a notification); nonce makes repeats distinct. */
  planRequest?: { id: string; nonce: number } | null
  onHeaderChange?: (header: SavingsHeader) => void
}) {
  const [screen, setScreen] = useState<Screen>({ name: 'chooser' })
  const [detailPlanName, setDetailPlanName] = useState('')
  const [preferences, setPreferences] = useState<RegionalPreferences>()
  const [preferencesError, setPreferencesError] = useState('')
  const [preferencesRevision, setPreferencesRevision] = useState(0)
  const lastEntry = useRef(0)
  const planDateToday = usePlanDate(visible, preferences?.timezone)
  const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Lagos'
  const today = planDateToday ?? calendarToday(browserTimezone)
  const preferredCurrency = preferences?.currency

  useEffect(() => {
    if (entryRequest > lastEntry.current) {
      lastEntry.current = entryRequest
      setScreen({ name: 'chooser' })
    }
  }, [entryRequest])

  const lastPlanRequest = useRef(0)
  const [planEntryError, setPlanEntryError] = useState('')
  useEffect(() => {
    if (!planRequest || planRequest.nonce === lastPlanRequest.current) return
    lastPlanRequest.current = planRequest.nonce
    const controller = new AbortController()
    setPlanEntryError('')
    readSavingsPlan(planRequest.id, controller.signal)
      .then(plan => {
        if (controller.signal.aborted) return
        setDetailPlanName(plan.name)
        setScreen({ name: 'detail', kind: savingsKindOf(plan.type) ?? 'general', planId: plan.id })
      })
      .catch(failure => {
        if (!controller.signal.aborted) {
          setPlanEntryError(savingsFailure(failure, 'That savings plan could not be opened.'))
        }
      })
    return () => controller.abort()
  }, [planRequest])

  // Report the shell header for the current screen. The back handler is
  // rebuilt whenever the screen changes, so it never points at a stale
  // destination; the chooser leaves back to the shell (Home).
  useEffect(() => {
    if (!onHeaderChange) return
    if (screen.name === 'chooser') {
      onHeaderChange({ title: 'Choose Savings Type', backLabel: 'Back to Home', onBack: null })
    } else if (screen.name === 'category') {
      onHeaderChange({
        title: savingsKindLabels[screen.kind],
        backLabel: 'Back to Choose Savings Type',
        onBack: () => setScreen({ name: 'chooser' }),
      })
    } else if (screen.name === 'create') {
      onHeaderChange({
        title: 'Create Savings Plan',
        backLabel: `Back to ${savingsKindLabels[screen.kind]}`,
        onBack: () => setScreen({ name: 'category', kind: screen.kind }),
      })
    } else {
      onHeaderChange({
        title: detailPlanName || savingsKindLabels[screen.kind],
        backLabel: `Back to ${savingsKindLabels[screen.kind]}`,
        onBack: () => setScreen({ name: 'category', kind: screen.kind }),
      })
    }
  }, [screen, detailPlanName, onHeaderChange])

  useEffect(() => {
    if (!visible) return
    const controller = new AbortController()
    setPreferencesError('')
    accountRequest<RegionalPreferences>('/api/users/me/preferences', {
      method: 'GET', signal: controller.signal,
    }).then(value => {
      if (!controller.signal.aborted) setPreferences(value)
    }).catch(failure => {
      if (!controller.signal.aborted) setPreferencesError(savingsFailure(failure, 'Preferences could not be loaded.'))
    })
    return () => controller.abort()
  }, [visible, preferencesRevision])

  if (!visible) return null

  return (
    <section className="savings-workspace" aria-label="Savings">
      {preferencesError && (
        <p className="auth-error savings-notice" role="alert">
          Your currency and timezone preferences could not be loaded, so defaults are shown.{' '}
          <button type="button" className="auth-text-action" onClick={() => setPreferencesRevision(value => value + 1)}>
            Retry
          </button>
        </p>
      )}
      {planEntryError && <p className="auth-error savings-notice" role="alert">{planEntryError}</p>}
      {screen.name === 'chooser' && (
        <SavingsChooser
          preferredCurrency={preferredCurrency}
          preferencesSettled={Boolean(preferences || preferencesError)}
          onChoose={kind => setScreen({ name: 'category', kind })}
        />
      )}
      {screen.name === 'category' && (
        <SavingsCategory
          kind={screen.kind}
          preferredCurrency={preferredCurrency}
          onCreate={() => setScreen({ name: 'create', kind: screen.kind })}
          onOpen={(planId, record) => setScreen({ name: 'detail', kind: screen.kind, planId, record })}
        />
      )}
      {screen.name === 'create' && (
        <CreateSavingsPlan
          kind={screen.kind}
          today={today}
          preferredCurrency={preferredCurrency}
          onCreated={plan => setScreen({
            name: 'detail',
            kind: savingsKindOf(plan.type) ?? screen.kind,
            planId: plan.id,
          })}
        />
      )}
      {screen.name === 'detail' && (
        <SavingsPlanDetail
          key={screen.planId}
          planId={screen.planId}
          kind={screen.kind}
          today={today}
          startRecording={Boolean(screen.record)}
          onPlanName={setDetailPlanName}
        />
      )}
    </section>
  )
}

function SavingsSummaryCard({ preferredCurrency, preferencesSettled }: {
  preferredCurrency?: Currency
  preferencesSettled: boolean
}) {
  const [summary, setSummary] = useState<SavingsSummary>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  // The chooser remounts whenever the user returns to it (after creating a
  // plan or recording a contribution), so fetching on mount keeps the
  // summary fresh without a shared revision counter.
  useEffect(() => {
    if (!preferencesSettled) return
    const controller = new AbortController()
    setError('')
    readSavingsSummary(preferredCurrency, controller.signal).then(value => {
      if (!controller.signal.aborted) setSummary(value)
    }).catch(failure => {
      if (!controller.signal.aborted) {
        setError(savingsFailure(failure, 'Your savings summary could not be loaded.'))
      }
    })
    return () => controller.abort()
  }, [preferredCurrency, preferencesSettled, revision])

  if (error && !summary) {
    return (
      <p className="auth-error savings-notice" role="alert">
        Savings summary unavailable. {error}{' '}
        <button type="button" className="auth-text-action" onClick={() => setRevision(value => value + 1)}>
          Retry
        </button>
      </p>
    )
  }
  if (!summary) {
    return (
      <SkeletonSection label="Loading your savings summary…">
        <article className="savings-total-card">
          <SkeletonBar hero width="30%" height=".85rem" />
          <SkeletonBar hero width="55%" height="2.3rem" radius=".6rem" />
          <SkeletonBar hero width="70%" height=".8rem" />
        </article>
      </SkeletonSection>
    )
  }
  // No plans yet: the chooser guidance below is the whole message, so a
  // big zero card would only dominate an empty screen.
  if (Number(summary.planCount) === 0) return null

  const counts = [
    { label: 'active', value: Number(summary.activeCount) || 0 },
    { label: 'upcoming', value: Number(summary.upcomingCount) || 0 },
    { label: 'overdue', value: Number(summary.overdueCount) || 0 },
    { label: 'completed', value: Number(summary.completedCount) || 0 },
  ].filter(item => item.value > 0)
  const split = [
    !isZeroMoney(summary.initialSaved)
      && `${planMoney(summary.initialSaved, summary.currency)} already saved`,
    !isZeroMoney(summary.contributions)
      && `${planMoney(summary.contributions, summary.currency)} contributions`,
  ].filter(Boolean).join(' · ')
  return (
    <article className="savings-summary" aria-label="Savings summary">
      <p className="savings-summary-label">Total saved</p>
      <p className="savings-summary-amount">{planMoney(summary.totalSaved, summary.currency)}</p>
      {split && <p className="savings-summary-split">{split}</p>}
      {(counts.length > 0 || summary.otherCurrenciesPresent) && (
        <div className="savings-summary-foot">
          {counts.length > 0 && (
            <ul className="savings-summary-chips" aria-label="Plan status counts">
              {counts.map(item => (
                <li key={item.label} data-tone={item.label === 'overdue' ? 'overdue' : undefined}>
                  {item.value} {item.label}
                </li>
              ))}
            </ul>
          )}
          {summary.otherCurrenciesPresent && (
            <p className="savings-summary-note">Other currencies not included.</p>
          )}
        </div>
      )}
    </article>
  )
}

function SavingsChooser({ preferredCurrency, preferencesSettled, onChoose }: {
  preferredCurrency?: Currency
  preferencesSettled: boolean
  onChoose: (kind: SavingsKind) => void
}) {
  const options = [
    {
      kind: 'target' as const,
      icon: Target,
      title: 'Target-Based Savings',
      description: 'Save towards a goal with a target amount and deadline.',
    },
    {
      kind: 'general' as const,
      icon: Coins,
      title: 'General Savings',
      description: 'Build a habit at your own pace, with or without a target.',
    },
  ]
  return (
    <div className="savings-chooser">
      <SavingsSummaryCard preferredCurrency={preferredCurrency} preferencesSettled={preferencesSettled} />
      <div className="savings-chooser-grid">
        {options.map(({ kind, icon: Icon, title, description }) => (
          <button
            type="button" className="savings-chooser-card" key={kind}
            aria-label={`${title}. ${description}`}
            onClick={() => onChoose(kind)}
          >
            <span className="savings-chooser-icon"><Icon size={26} strokeWidth={1.7} aria-hidden="true" /></span>
            <span className="savings-chooser-text">
              <strong>{title}</strong>
              <span>{description}</span>
            </span>
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        ))}
      </div>
    </div>
  )
}

function SavingsCategory({ kind, preferredCurrency, onCreate, onOpen }: {
  kind: SavingsKind
  preferredCurrency?: Currency
  onCreate: () => void
  onOpen: (planId: string, record?: boolean) => void
}) {
  const [plans, setPlans] = useState<SavingsPlan[]>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const [selectedCurrency, setSelectedCurrency] = useState<Currency>()
  const [statusFilter, setStatusFilter] = useState('all')

  useEffect(() => {
    const controller = new AbortController()
    setPlans(undefined)
    setError('')
    readAllSavingsPlans(kind, controller.signal).then(value => {
      if (!controller.signal.aborted) setPlans(value)
    }).catch(failure => {
      if (!controller.signal.aborted) {
        setError(savingsFailure(failure, 'Your savings plans could not be loaded.'))
      }
    })
    return () => controller.abort()
  }, [kind, revision])

  const presentCurrencies = [...new Set((plans ?? []).map(plan => plan.currency))]
  const currency: Currency = selectedCurrency && presentCurrencies.includes(selectedCurrency)
    ? selectedCurrency
    : preferredCurrency && presentCurrencies.includes(preferredCurrency)
      ? preferredCurrency
      : presentCurrencies[0] ?? preferredCurrency ?? 'NGN'
  const currencyPlans = (plans ?? []).filter(plan => plan.currency === currency)
  const total = addMoneyAmounts(currencyPlans.map(plan => plan.totalSaved))
  const statuses = [...new Map(currencyPlans.map(plan => [plan.status, statusLabel(plan)])).entries()]
  const visiblePlans = statusFilter === 'all'
    ? currencyPlans
    : currencyPlans.filter(plan => plan.status === statusFilter)
  const otherCurrencies = presentCurrencies.filter(code => code !== currency)
  const emptyCopy = kind === 'target'
    ? 'Start saving towards something important to you.'
    : 'Build your savings habit at your own pace.'

  return (
    <div className="savings-category">
      {error && (
        <p className="auth-error savings-notice" role="alert">{error}{' '}
          <button type="button" className="auth-text-action" onClick={() => setRevision(value => value + 1)}>
            Retry
          </button>
        </p>
      )}
      {!plans && !error && <SavingsCategorySkeleton />}

      {plans && plans.length === 0 && (
        <div className="savings-empty">
          <PiggyBank size={44} strokeWidth={1.5} aria-hidden="true" />
          <p>{emptyCopy}</p>
          <button type="button" className="welcome-action welcome-action-primary" onClick={onCreate}>
            Create Savings Plan
          </button>
        </div>
      )}

      {plans && plans.length > 0 && (
        <>
          <div className="savings-category-actions">
            <button type="button" className="welcome-action welcome-action-primary" onClick={onCreate}>
              <Plus size={18} aria-hidden="true" />New plan
            </button>
          </div>

          <article className="savings-total-card">
            <p className="savings-total-label">Total saved</p>
            <p className="savings-total-amount">{planMoney(total, currency)}</p>
            <p className="savings-total-meta">
              {currencyPlans.length} {currencyPlans.length === 1 ? 'plan' : 'plans'} · {currency}
              {otherCurrencies.length > 0 && (
                <> · Savings in {otherCurrencies.join(', ')} are not included in this total.</>
              )}
            </p>
            {presentCurrencies.length > 1 && (
              <label className="savings-currency-select">
                Currency
                <select
                  value={currency}
                  onChange={event => { setSelectedCurrency(event.currentTarget.value as Currency); setStatusFilter('all') }}
                >
                  {presentCurrencies.map(code => <option key={code} value={code}>{code}</option>)}
                </select>
              </label>
            )}
          </article>

          {statuses.length > 1 && (
            <div className="savings-filter-chips" role="group" aria-label="Filter plans by status">
              <button
                type="button" aria-pressed={statusFilter === 'all'}
                data-selected={statusFilter === 'all' || undefined}
                onClick={() => setStatusFilter('all')}
              >
                All ({currencyPlans.length})
              </button>
              {statuses.map(([status, label]) => (
                <button
                  key={status} type="button" aria-pressed={statusFilter === status}
                  data-selected={statusFilter === status || undefined}
                  onClick={() => setStatusFilter(status)}
                >
                  {label} ({currencyPlans.filter(plan => plan.status === status).length})
                </button>
              ))}
            </div>
          )}

          {visiblePlans.length === 0 ? (
            <p className="savings-empty-copy" role="status">
              No {savingsKindLabels[kind].toLowerCase()} plans match this view.
            </p>
          ) : (
            <ul className="savings-plan-list">
              {visiblePlans.map(plan => (
                <li key={plan.id}>
                  <SavingsPlanCard plan={plan} onOpen={record => onOpen(plan.id, record)} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}

function SavingsPlanCard({ plan, onOpen }: { plan: SavingsPlan; onOpen: (record?: boolean) => void }) {
  const kind = savingsKindOf(plan.type)
  return (
    <article className="savings-plan-card">
      <div className="savings-plan-card-top">
        <span className="savings-plan-icon">
          {kind === 'target' ? <Target size={22} aria-hidden="true" /> : <Coins size={22} aria-hidden="true" />}
        </span>
        <div>
          <h2>
            <button
              type="button" className="savings-plan-open"
              aria-label={`View ${plan.name}`}
              onClick={() => onOpen()}
            >
              {plan.name}
            </button>
          </h2>
          <p>{frequencyLabel(plan.frequency)} · {statusLabel(plan)}</p>
        </div>
      </div>
      {plan.targetAmount ? (
        <>
          <dl className="savings-plan-figures">
            <div><dt>Saved</dt><dd>{planMoney(plan.totalSaved, plan.currency)}</dd></div>
            <div><dt>Target</dt><dd>{planMoney(plan.targetAmount, plan.currency)}</dd></div>
            <div>
              <dt>Remaining</dt>
              <dd>{plan.remainingToTarget != null
                ? planMoney(plan.remainingToTarget, plan.currency)
                : planMoney(subtractMoneyAmounts(plan.targetAmount, plan.totalSaved), plan.currency)}</dd>
            </div>
          </dl>
          <ProgressBar plan={plan} />
        </>
      ) : (
        <dl className="savings-plan-figures">
          <div><dt>Total saved</dt><dd>{planMoney(plan.totalSaved, plan.currency)}</dd></div>
          <div><dt>Contributions</dt><dd>{plan.contributionCount}</dd></div>
          <div><dt>Target</dt><dd>No target set</dd></div>
        </dl>
      )}
      <div className="savings-plan-card-actions">
        <button type="button" className="welcome-action welcome-action-primary" onClick={() => onOpen(true)}>
          Record savings
        </button>
      </div>
    </article>
  )
}

type CreateValues = {
  name: string
  currency: Currency
  startDate: string
  frequency: string
  targetAmount: string
  targetDate: string
  expectedContributionAmount: string
  initialSavedAmount: string
  reminderTime: string
}

function optionalAmount(input: string, currency: Currency, allowZero = false): string | null | undefined {
  const trimmed = input.trim()
  if (!trimmed) return null
  if (allowZero && /^0+(?:\.0{1,2})?$/.test(trimmed.replaceAll(',', ''))) return '0.00'
  return decimalAmountFromInput(trimmed, currency) ?? undefined
}

function CreateSavingsPlan({ kind, today, preferredCurrency, onCreated }: {
  kind: SavingsKind
  today: string
  preferredCurrency?: Currency
  onCreated: (plan: SavingsPlan) => void
}) {
  const [values, setValues] = useState<CreateValues>({
    name: '',
    currency: preferredCurrency ?? 'NGN',
    startDate: today,
    frequency: 'daily',
    targetAmount: '',
    targetDate: '',
    expectedContributionAmount: '',
    initialSavedAmount: '',
    reminderTime: '19:00',
  })
  const currencyTouched = useRef(false)
  const [reviewing, setReviewing] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [draft, setDraft] = useState<SavingsPlanDraft>()
  const [conflict, setConflict] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})
  const busy = useRef(false)
  const locked = Boolean(draft)

  useEffect(() => {
    if (preferredCurrency && !currencyTouched.current) {
      setValues(current => ({ ...current, currency: preferredCurrency }))
    }
  }, [preferredCurrency])

  const set = (key: keyof CreateValues, value: string) => {
    if (key === 'currency') currencyTouched.current = true
    setValues(current => ({ ...current, [key]: value }))
  }

  // Optional fields live behind a disclosure; it must reopen whenever it
  // holds entered values (e.g. back from review) or a field error, so
  // nothing the user typed is ever hidden.
  const optionalHasValues = Boolean(
    values.targetDate || values.expectedContributionAmount || values.initialSavedAmount
    || values.reminderTime !== '19:00' || (kind === 'general' && values.targetAmount),
  )
  useEffect(() => {
    const optionalErrorKeys = [
      'targetdate', 'expectedcontributionamount', 'initialsavedamount', 'remindertime',
      ...(kind === 'general' ? ['targetamount'] : []),
    ]
    if (optionalErrorKeys.some(key => fieldErrors[key]?.length)) setMoreOpen(true)
  }, [fieldErrors, kind])

  function validate(): SavingsPlanDraft | undefined {
    const errors: Record<string, string[]> = {}
    const name = values.name.trim()
    if (!name) errors.name = ['Enter a plan name.']
    if (!values.startDate) errors.startdate = ['Choose a start date.']
    if (values.targetDate && values.startDate && values.targetDate < values.startDate) {
      errors.targetdate = ['The completion date cannot be before the start date.']
    }
    const targetAmount = optionalAmount(values.targetAmount, values.currency)
    if (kind === 'target' && !values.targetAmount.trim()) {
      errors.targetamount = ['Enter the target amount for this plan.']
    } else if (targetAmount === undefined) {
      errors.targetamount = ['Enter a positive target amount with up to two decimal places.']
    }
    const expected = optionalAmount(values.expectedContributionAmount, values.currency)
    if (expected === undefined) {
      errors.expectedcontributionamount = ['Enter a positive expected contribution with up to two decimal places.']
    }
    const initial = optionalAmount(values.initialSavedAmount, values.currency, true)
    if (initial === undefined) {
      errors.initialsavedamount = ['Enter the amount already saved with up to two decimal places.']
    }
    setFieldErrors(errors)
    if (Object.keys(errors).length) return undefined
    return {
      clientSubmissionId: draft?.clientSubmissionId ?? crypto.randomUUID(),
      type: savingsTypeWire[kind],
      name,
      currency: values.currency,
      startDate: values.startDate,
      frequency: values.frequency,
      targetAmount: targetAmount ?? null,
      targetDate: values.targetDate || null,
      expectedContributionAmount: expected ?? null,
      initialSavedAmount: initial ?? null,
      reminderTime: values.reminderTime || null,
    }
  }

  async function submitDraft(payload: SavingsPlanDraft) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    setFieldErrors({})
    setDraft(payload)
    try {
      const saved = await createSavingsPlan(payload)
      onCreated(saved)
    } catch (failure) {
      setFieldErrors(serverFieldErrors(failure))
      setError(savingsFailure(
        failure,
        'This submission conflicts with a saved plan. Check your plans before starting a new submission.',
      ))
      if (failure instanceof ApiError && failure.status === 400) {
        // The server rejected the details, so nothing was saved: unlock the
        // form (inputs are preserved) and let the user correct them.
        setDraft(undefined)
        setReviewing(false)
      }
      if (failure instanceof ApiError && failure.status === 409) setConflict(true)
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  function onReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (locked) return
    if (validate()) setReviewing(true)
  }

  function onConfirm() {
    if (draft) {
      if (!conflict) void submitDraft(draft)
      return
    }
    const payload = validate()
    if (payload) void submitDraft(payload)
  }

  const reviewRows: [string, string][] = [
    ['Plan type', savingsKindLabels[kind]],
    ['Plan name', values.name.trim() || '—'],
    ['Currency', values.currency],
    ['Start date', values.startDate ? planDate(values.startDate) : '—'],
    ['Frequency', frequencyLabel(values.frequency)],
    ['Target amount', values.targetAmount.trim()
      ? planMoney(optionalAmount(values.targetAmount, values.currency) ?? '0.00', values.currency)
      : 'Not specified'],
    ['Completion date', values.targetDate ? planDate(values.targetDate) : 'Not specified'],
    ['Expected contribution', values.expectedContributionAmount.trim()
      ? planMoney(optionalAmount(values.expectedContributionAmount, values.currency) ?? '0.00', values.currency)
      : 'Not specified'],
    ['Amount already saved', values.initialSavedAmount.trim()
      ? planMoney(optionalAmount(values.initialSavedAmount, values.currency, true) ?? '0.00', values.currency)
      : 'Not specified'],
    ['Reminder time', values.reminderTime ? formatReminderTime(values.reminderTime) : 'Not specified'],
  ]

  const targetAmountField = (
    <label>{kind === 'target' ? 'Target amount' : 'Target amount (optional)'}
      <input
        name="targetAmount" inputMode="decimal" value={values.targetAmount}
        placeholder="0.00"
        onChange={event => set('targetAmount', event.currentTarget.value)}
      />
      <FieldError errors={fieldErrors} name="targetamount" />
    </label>
  )

  return (
    <div className="savings-create">
      <p className="savings-lede">
        {kind === 'target' ? 'For a specific goal.' : 'At your own pace.'}{' '}
        No income or budget needed.
      </p>
      {error && <p className="auth-error savings-notice" role="alert">{error}</p>}
      {locked && !pending && (
        <p className="savings-note" role="status">
          {conflict
            ? 'This submission conflicts with a saved plan. Review your plans before discarding it and starting again.'
            : 'The save could not be confirmed. Retry the same submission to avoid creating a duplicate plan.'}
        </p>
      )}

      {!reviewing ? (
        <form className="savings-form-card" onSubmit={onReview} noValidate>
          <fieldset className="savings-fields" disabled={pending || locked}>
            <label>Plan name
              <input
                name="name" required value={values.name} autoComplete="off"
                placeholder={kind === 'target' ? 'e.g. New laptop' : 'e.g. Personal savings'}
                onChange={event => set('name', event.currentTarget.value)}
              />
              <FieldError errors={fieldErrors} name="name" />
            </label>
            <label>Currency
              <select
                name="currency" value={values.currency}
                onChange={event => set('currency', event.currentTarget.value)}
              >
                {currencies.map(code => <option key={code} value={code}>{code}</option>)}
              </select>
              <FieldError errors={fieldErrors} name="currency" />
            </label>
            <label>Start date
              <input
                name="startDate" type="date" required value={values.startDate}
                onChange={event => set('startDate', event.currentTarget.value)}
              />
              <FieldError errors={fieldErrors} name="startdate" />
            </label>
            <label>Frequency
              <select
                name="frequency" value={values.frequency}
                onChange={event => set('frequency', event.currentTarget.value)}
              >
                {savingsFrequencies.map(item => (
                  <option key={item.wire} value={item.wire}>{item.label}</option>
                ))}
              </select>
              <FieldError errors={fieldErrors} name="frequency" />
            </label>
            {kind === 'target' && targetAmountField}
          </fieldset>

          <button
            type="button" className="savings-more-toggle"
            aria-expanded={moreOpen} aria-controls="savings-more-options"
            onClick={() => setMoreOpen(open => !open)}
          >
            More options (optional)
            <ChevronDown size={18} aria-hidden="true" data-open={moreOpen || undefined} />
          </button>
          {moreOpen && (
            <fieldset className="savings-fields" id="savings-more-options" disabled={pending || locked}>
              {kind === 'general' && targetAmountField}
              <label>Completion date
                <input
                  name="targetDate" type="date" value={values.targetDate} min={values.startDate || undefined}
                  onChange={event => set('targetDate', event.currentTarget.value)}
                />
                <FieldError errors={fieldErrors} name="targetdate" />
              </label>
              <label>Expected contribution
                <input
                  name="expectedContributionAmount" inputMode="decimal"
                  value={values.expectedContributionAmount} placeholder="0.00"
                  onChange={event => set('expectedContributionAmount', event.currentTarget.value)}
                />
                <FieldError errors={fieldErrors} name="expectedcontributionamount" />
              </label>
              <label>Amount already saved
                <input
                  name="initialSavedAmount" inputMode="decimal" value={values.initialSavedAmount}
                  placeholder="0.00"
                  onChange={event => set('initialSavedAmount', event.currentTarget.value)}
                />
                <span className="savings-field-hint">
                  Money you have already put aside. It counts towards the total, but not as a new contribution.
                </span>
                <FieldError errors={fieldErrors} name="initialsavedamount" />
              </label>
              <label>Reminder time
                <input
                  name="reminderTime" type="time" value={values.reminderTime}
                  onChange={event => set('reminderTime', event.currentTarget.value)}
                />
                <span className="savings-field-hint">
                  Reminder delivery arrives in the notification update.
                </span>
                <FieldError errors={fieldErrors} name="remindertime" />
              </label>
            </fieldset>
          )}
          <div className="savings-actions">
            <button type="submit" className="welcome-action welcome-action-primary" disabled={pending || locked}>
              Review plan
            </button>
          </div>
        </form>
      ) : (
        <div className="savings-form-card">
          <h2 className="savings-card-title">Review your plan</h2>
          <dl className="savings-facts">
            {reviewRows.map(([label, value]) => (
              <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
            ))}
          </dl>
          <p className="savings-note">
            The financial details of this plan cannot be changed after it is created.
            Only the reminder time can be adjusted later. Daily Pace only records
            your savings — it doesn’t hold your money.
          </p>
          <div className="savings-actions">
            <button
              type="button" className="welcome-action welcome-action-primary"
              disabled={pending || conflict} onClick={onConfirm}
            >
              {pending ? 'Creating plan…' : locked ? 'Retry same submission' : 'Confirm and create plan'}
            </button>
            {!locked && (
              <button
                type="button" className="auth-text-action" disabled={pending}
                onClick={() => { setReviewing(false); if (optionalHasValues) setMoreOpen(true) }}
              >
                Back to edit
              </button>
            )}
            {locked && (
              <button
                type="button" className="auth-text-action" disabled={pending}
                onClick={() => { setDraft(undefined); setConflict(false); setError('') }}
              >
                Discard this submission
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function SavingsPlanDetail({ planId, kind, today, startRecording, onPlanName }: {
  planId: string
  kind: SavingsKind
  today: string
  startRecording: boolean
  onPlanName: (name: string) => void
}) {
  const [plan, setPlan] = useState<SavingsPlan>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [revision, setRevision] = useState(0)
  const [recording, setRecording] = useState(startRecording)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    readSavingsPlan(planId, controller.signal).then(value => {
      if (!controller.signal.aborted) setPlan(value)
    }).catch(failure => {
      if (!controller.signal.aborted) {
        setError(savingsFailure(failure, 'This savings plan could not be loaded.'))
      }
    })
    return () => controller.abort()
  }, [planId, revision])

  useEffect(() => {
    onPlanName(plan?.name ?? '')
    return () => onPlanName('')
  }, [plan?.name, onPlanName])

  const planKind = plan ? savingsKindOf(plan.type) ?? kind : kind
  const recordedTotal = plan
    ? subtractMoneyAmounts(plan.totalSaved, plan.initialSavedAmount)
    : undefined

  return (
    <div className="savings-detail">
      {notice && <p className="savings-note" role="status">{notice}</p>}
      {error && (
        <p className="auth-error savings-notice" role="alert">{error}{' '}
          <button type="button" className="auth-text-action" onClick={() => setRevision(value => value + 1)}>
            Retry
          </button>
        </p>
      )}
      {!plan && !error && <SavingsDetailSkeleton />}
      {plan && (
        <>
          <article className="savings-detail-card">
            <div className="savings-plan-card-top">
              <span className="savings-plan-icon">
                {planKind === 'target'
                  ? <Target size={22} aria-hidden="true" />
                  : <Coins size={22} aria-hidden="true" />}
              </span>
              <div>
                <p className="savings-detail-meta">
                  {planKind === 'target' ? 'Target-based' : 'General'} · {frequencyLabel(plan.frequency)} · {statusLabel(plan)}
                </p>
              </div>
            </div>

            {plan.targetAmount ? (
              <>
                <dl className="savings-plan-figures savings-detail-figures">
                  <div><dt>Saved</dt><dd>{planMoney(plan.totalSaved, plan.currency)}</dd></div>
                  <div><dt>Target</dt><dd>{planMoney(plan.targetAmount, plan.currency)}</dd></div>
                  <div>
                    <dt>Remaining</dt>
                    <dd>{plan.remainingToTarget != null
                      ? planMoney(plan.remainingToTarget, plan.currency)
                      : planMoney(subtractMoneyAmounts(plan.targetAmount, plan.totalSaved), plan.currency)}</dd>
                  </div>
                </dl>
                <ProgressBar plan={plan} />
              </>
            ) : (
              <dl className="savings-plan-figures savings-detail-figures">
                <div><dt>Total saved</dt><dd>{planMoney(plan.totalSaved, plan.currency)}</dd></div>
                <div><dt>Contributions</dt><dd>{plan.contributionCount}</dd></div>
                <div><dt>Target</dt><dd>No target set</dd></div>
              </dl>
            )}

            {plan.completedLate && (
              <p className="savings-note" role="status">
                Target reached after the original deadline — completed late. Well done.
              </p>
            )}
            {plan.deadlinePassed && !plan.completedOn && (
              <p className="savings-note" role="status">
                The target date has passed. You can still record contributions towards this plan.
              </p>
            )}

            <dl className="savings-facts">
              {!isZeroMoney(plan.initialSavedAmount) && (
                <div>
                  <dt>Amount already saved at start</dt>
                  <dd>{planMoney(plan.initialSavedAmount, plan.currency)}</dd>
                </div>
              )}
              {recordedTotal !== undefined && (
                <div>
                  <dt>Recorded contributions</dt>
                  <dd>{planMoney(recordedTotal, plan.currency)}</dd>
                </div>
              )}
              <div><dt>Start date</dt><dd>{planDate(plan.startDate)}</dd></div>
              {plan.targetDate && (
                <div><dt>Target date</dt><dd>{planDate(plan.targetDate)}</dd></div>
              )}
              {plan.daysRemaining != null && !plan.completedOn && (
                <div><dt>Days remaining</dt><dd>{plan.daysRemaining}</dd></div>
              )}
              {plan.completedOn && (
                <div><dt>Completed on</dt><dd>{planDate(plan.completedOn)}</dd></div>
              )}
              {plan.expectedContributionAmount && (
                <div>
                  <dt>Expected contribution</dt>
                  <dd>{planMoney(plan.expectedContributionAmount, plan.currency)} · {frequencyLabel(plan.frequency)}</dd>
                </div>
              )}
              {plan.suggestedContribution && (
                <div>
                  <dt>Suggested contribution</dt>
                  <dd>{planMoney(plan.suggestedContribution, plan.currency)}</dd>
                </div>
              )}
              {plan.remainingScheduledPeriods != null && (
                <div><dt>Remaining periods</dt><dd>{plan.remainingScheduledPeriods}</dd></div>
              )}
            </dl>

            {!recording && (
              <button
                type="button" className="welcome-action welcome-action-primary savings-record-button"
                onClick={() => setRecording(true)}
              >
                Record savings
              </button>
            )}
          </article>

          {recording && (
            <RecordContribution
              plan={plan}
              today={today}
              onCancel={() => setRecording(false)}
              onSaved={() => {
                setRecording(false)
                setNotice('Savings recorded. Your plan has been updated.')
                setRevision(value => value + 1)
              }}
              onConflict={() => setRevision(value => value + 1)}
            />
          )}

          <SavingsHistory key={`history-${revision}`} plan={plan} />
          <SavingsCalendarView key={`calendar-${revision}`} plan={plan} today={today} />

          <SavingsReminderEditor
            plan={plan}
            onUpdated={reminder => {
              setPlan(current => current ? { ...current, reminder } : current)
              setNotice('Reminder time updated.')
              setRevision(value => value + 1)
            }}
          />
        </>
      )}
    </div>
  )
}

function RecordContribution({ plan, today, onCancel, onSaved, onConflict }: {
  plan: SavingsPlan
  today: string
  onCancel: () => void
  onSaved: () => void
  onConflict: () => void
}) {
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today < plan.startDate ? plan.startDate : today)
  const [notes, setNotes] = useState('')
  const [draft, setDraft] = useState<SavingsContributionDraft>()
  const [conflict, setConflict] = useState(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({})
  const busy = useRef(false)
  const locked = Boolean(draft)

  async function submitDraft(payload: SavingsContributionDraft) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setError('')
    setFieldErrors({})
    setDraft(payload)
    try {
      await recordSavingsContribution(plan.id, payload)
      onSaved()
    } catch (failure) {
      setFieldErrors(serverFieldErrors(failure))
      setError(savingsFailure(
        failure,
        'This contribution conflicts with a saved record. The plan has been refreshed — check the history before recording again.',
      ))
      if (failure instanceof ApiError && failure.status === 400) setDraft(undefined)
      if (failure instanceof ApiError && failure.status === 409) {
        setConflict(true)
        onConflict()
      }
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (draft) {
      if (!conflict) void submitDraft(draft)
      return
    }
    const errors: Record<string, string[]> = {}
    const parsedAmount = decimalAmountFromInput(amount, plan.currency)
    if (!parsedAmount) errors.amount = ['Enter a positive amount with up to two decimal places.']
    if (!date) errors.contributiondate = ['Choose the date you saved.']
    else if (date < plan.startDate) errors.contributiondate = ['The date cannot be before the plan start date.']
    else if (date > today) errors.contributiondate = ['The date cannot be in the future.']
    setFieldErrors(errors)
    if (Object.keys(errors).length || !parsedAmount) return
    void submitDraft({
      clientSubmissionId: crypto.randomUUID(),
      amount: parsedAmount,
      contributionDate: date,
      notes: notes.trim() || null,
    })
  }

  return (
    <form className="savings-form-card" onSubmit={onSubmit} noValidate>
      <h2 className="savings-card-title">Record savings</h2>
      <p className="savings-lede">
        Record money you have already put aside for {plan.name}. This does not change your
        income, expenses or budget balances.
      </p>
      {error && <p className="auth-error savings-notice" role="alert">{error}</p>}
      {locked && !pending && (
        <p className="savings-note" role="status">
          {conflict
            ? 'Review the contribution history before discarding this submission and recording a new one.'
            : 'The save could not be confirmed. Retry the same submission to avoid recording it twice.'}
        </p>
      )}
      <fieldset className="savings-fields" disabled={pending || locked}>
        <label>Amount ({plan.currency})
          <input
            name="amount" inputMode="decimal" required value={amount} placeholder="0.00"
            onChange={event => setAmount(event.currentTarget.value)}
          />
          <FieldError errors={fieldErrors} name="amount" />
        </label>
        <label>Date saved
          <input
            name="contributionDate" type="date" required value={date}
            min={plan.startDate} max={today}
            onChange={event => setDate(event.currentTarget.value)}
          />
          <FieldError errors={fieldErrors} name="contributiondate" />
        </label>
        <label className="savings-field-wide">Note (optional)
          <textarea
            name="notes" rows={2} value={notes}
            onChange={event => setNotes(event.currentTarget.value)}
          />
          <FieldError errors={fieldErrors} name="notes" />
        </label>
      </fieldset>
      <div className="savings-actions">
        <button
          type="submit" className="welcome-action welcome-action-primary"
          disabled={pending || conflict}
        >
          {pending ? 'Recording…' : locked ? 'Retry same submission' : 'Record savings'}
        </button>
        {locked ? (
          <button
            type="button" className="auth-text-action" disabled={pending}
            onClick={() => { setDraft(undefined); setConflict(false); setError('') }}
          >
            Discard this submission
          </button>
        ) : (
          <button type="button" className="auth-text-action" disabled={pending} onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}

function SavingsReminderEditor({ plan, onUpdated }: {
  plan: SavingsPlan
  onUpdated: (reminder: SavingsReminder) => void
}) {
  const reminder = plan.reminder
  const [time, setTime] = useState(reminder?.localTime?.slice(0, 5) ?? '19:00')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const busy = useRef(false)

  useEffect(() => {
    setTime(reminder?.localTime?.slice(0, 5) ?? '19:00')
  }, [reminder?.localTime])

  if (!reminder) return null

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy.current || !time) return
    busy.current = true
    setPending(true)
    setError('')
    try {
      onUpdated(await updateSavingsReminderTime(plan.id, time))
    } catch (failure) {
      setError(savingsFailure(failure, 'The reminder time could not be updated.'))
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  return (
    <section className="savings-form-card" aria-labelledby="savings-reminder-title">
      <h2 className="savings-card-title" id="savings-reminder-title">
        <Bell size={19} aria-hidden="true" /> Reminder
      </h2>
      <p className="savings-lede">
        {reminder.enabled
          ? `${frequencyLabel(plan.frequency)} · ${formatReminderTime(reminder.localTime)}`
          : 'Not enabled for this plan.'}
        {reminder.enabled && reminder.allowedByPreferences
          && ' Alerts follow your notification settings.'}
      </p>
      {!reminder.allowedByPreferences && (
        <p className="savings-note">
          Turned off in your notification preferences.
        </p>
      )}
      {error && <p className="auth-error savings-notice" role="alert">{error}</p>}
      <form className="savings-reminder-form" onSubmit={onSubmit}>
        <label>Reminder time
          <input
            type="time" required value={time} disabled={pending}
            onChange={event => setTime(event.currentTarget.value)}
          />
        </label>
        <button type="submit" className="savings-secondary-button" disabled={pending || !time}>
          {pending ? 'Saving…' : 'Save time'}
        </button>
      </form>
    </section>
  )
}

function SavingsHistory({ plan }: { plan: SavingsPlan }) {
  const [items, setItems] = useState<SavingsContribution[]>()
  const [totalCount, setTotalCount] = useState(0)
  const [page, setPage] = useState(1)
  const [error, setError] = useState('')
  const [loadingMore, setLoadingMore] = useState(false)
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [applied, setApplied] = useState<{ from: string; to: string }>({ from: '', to: '' })
  const [filterError, setFilterError] = useState('')
  const [revision, setRevision] = useState(0)
  const [filtersOpen, setFiltersOpen] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    setItems(undefined)
    setError('')
    setPage(1)
    readSavingsContributions(plan.id, { from: applied.from || undefined, to: applied.to || undefined, page: 1 }, controller.signal)
      .then(result => {
        if (controller.signal.aborted) return
        setItems(result.items)
        setTotalCount(Number(result.totalCount))
      })
      .catch(failure => {
        if (!controller.signal.aborted) {
          setError(savingsFailure(failure, 'Contribution history could not be loaded.'))
        }
      })
    return () => controller.abort()
  }, [plan.id, applied, revision])

  async function loadMore() {
    if (loadingMore || !items) return
    setLoadingMore(true)
    setError('')
    try {
      const nextPage = page + 1
      const result = await readSavingsContributions(
        plan.id,
        { from: applied.from || undefined, to: applied.to || undefined, page: nextPage },
        new AbortController().signal,
      )
      setItems(current => [...(current ?? []), ...result.items])
      setTotalCount(Number(result.totalCount))
      setPage(nextPage)
    } catch (failure) {
      setError(savingsFailure(failure, 'More contributions could not be loaded.'))
    } finally {
      setLoadingMore(false)
    }
  }

  function applyFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (from && to && from > to) {
      setFilterError('The start date cannot be after the end date.')
      return
    }
    setFilterError('')
    setApplied({ from, to })
  }

  const filtered = Boolean(applied.from || applied.to)
  // Filters only make sense once something exists to filter. An active
  // filter keeps them reachable even when the range matches nothing.
  const hasContributions = Number(plan.contributionCount) > 0 || totalCount > 0
    || (items?.length ?? 0) > 0 || filtered

  useEffect(() => {
    if (filtered) setFiltersOpen(true)
  }, [filtered])

  return (
    <section className="savings-form-card" aria-labelledby="savings-history-title">
      <div className="savings-section-heading">
        <h2 className="savings-card-title" id="savings-history-title">History</h2>
        {hasContributions && (
          <button
            type="button" className="savings-secondary-button savings-filter-toggle"
            aria-expanded={filtersOpen} aria-controls="savings-history-filters"
            onClick={() => setFiltersOpen(open => !open)}
          >
            Filter <ChevronDown size={16} aria-hidden="true" data-open={filtersOpen || undefined} />
          </button>
        )}
      </div>
      {!isZeroMoney(plan.initialSavedAmount) && (
        <p className="savings-note">
          Amount already saved at start: {planMoney(plan.initialSavedAmount, plan.currency)}.
          This is shown separately and is not a recorded contribution.
        </p>
      )}
      {hasContributions && filtersOpen && (
        <form className="savings-history-filters" id="savings-history-filters" onSubmit={applyFilters}>
          <label>From
            <input type="date" value={from} onChange={event => setFrom(event.currentTarget.value)} />
          </label>
          <label>To
            <input type="date" value={to} onChange={event => setTo(event.currentTarget.value)} />
          </label>
          <div className="savings-history-filter-actions">
            <button type="submit" className="savings-secondary-button">Apply</button>
            {filtered && (
              <button
                type="button" className="auth-text-action"
                onClick={() => { setFrom(''); setTo(''); setApplied({ from: '', to: '' }) }}
              >
                Clear filters
              </button>
            )}
          </div>
        </form>
      )}
      {filterError && <p className="auth-error" role="alert">{filterError}</p>}
      {error && (
        <p className="auth-error savings-notice" role="alert">{error}{' '}
          <button type="button" className="auth-text-action" onClick={() => setRevision(value => value + 1)}>
            Retry
          </button>
        </p>
      )}
      {!items && !error && <SavingsHistorySkeleton />}
      {items && items.length === 0 && (
        <p className="savings-empty-copy" role="status">
          {filtered
            ? 'No contributions in this date range.'
            : 'No contributions recorded yet. Record your first savings above.'}
        </p>
      )}
      {items && items.length > 0 && (
        <>
          <ul className="savings-history-list">
            {items.map(item => (
              <li key={item.id}>
                <div>
                  <strong>{planDate(item.contributionDate)}</strong>
                  {item.notes && <span>{item.notes}</span>}
                </div>
                <strong className="savings-history-amount">{planMoney(item.amount, plan.currency)}</strong>
              </li>
            ))}
          </ul>
          {items.length < totalCount && (
            <button
              type="button" className="savings-secondary-button" disabled={loadingMore}
              onClick={() => void loadMore()}
            >
              {loadingMore ? 'Loading…' : `Load more (${items.length} of ${totalCount})`}
            </button>
          )}
        </>
      )}
    </section>
  )
}

type CalendarTone =
  | 'saved' | 'partial' | 'missed' | 'completed' | 'exceeded'
  | 'neutral' | 'open' | 'upcoming' | 'unknown'

function calendarTone(state: string): CalendarTone {
  const normalized = state.toLowerCase().replace(/[^a-z]/g, '')
  // Exact quiet states first: 'nocontribution' contains 'contribut' and
  // must not be read as a saved day.
  if (['flexible', 'neutral', 'none', 'nosaving', 'nocontribution', 'notrecorded', 'unrecorded', 'norecord'].includes(normalized)) return 'neutral'
  if (['upcoming', 'future'].includes(normalized)) return 'upcoming'
  if (['open', 'pending', 'current', 'stillopen'].includes(normalized)) return 'open'
  if (normalized.includes('miss')) return 'missed'
  if (normalized.includes('partial')) return 'partial'
  if (normalized.includes('exceed')) return 'exceeded'
  if (normalized.includes('complet')) return 'completed'
  // The backend calls a day with a contribution 'recorded'.
  if (normalized.includes('record') || normalized.includes('saved') || normalized.includes('contribut')) return 'saved'
  return 'unknown'
}

// Quiet days (neutral, upcoming, unrecognised) get no dot and no legend
// entry; only states that mean something are marked.
const quietTones: CalendarTone[] = ['neutral', 'upcoming', 'unknown']

const toneLabels: Record<CalendarTone, string> = {
  saved: 'Saved',
  partial: 'Partial',
  missed: 'Missed',
  completed: 'Completed',
  exceeded: 'Exceeded',
  neutral: 'Neutral',
  open: 'Still open',
  upcoming: 'Upcoming',
  unknown: 'Other',
}

const toneOrder: CalendarTone[] = [
  'saved', 'completed', 'exceeded', 'partial', 'missed', 'open',
]

function monthBounds(month: string): { from: string; to: string; days: number } {
  const [year, monthNumber] = month.split('-').map(Number)
  const days = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(days).padStart(2, '0')}`, days }
}

function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number)
  const date = new Date(Date.UTC(year, monthNumber - 1 + delta, 1))
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function SavingsCalendarView({ plan, today }: { plan: SavingsPlan; today: string }) {
  const [month, setMonth] = useState(today.slice(0, 7))
  const [calendar, setCalendar] = useState<SavingsCalendar>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const { from, to, days } = monthBounds(month)

  useEffect(() => {
    const controller = new AbortController()
    setCalendar(undefined)
    setError('')
    readSavingsCalendar(plan.id, from, to, controller.signal).then(value => {
      if (!controller.signal.aborted) setCalendar(value)
    }).catch(failure => {
      if (!controller.signal.aborted) {
        setError(savingsFailure(failure, 'The savings calendar could not be loaded.'))
      }
    })
    return () => controller.abort()
  }, [plan.id, from, to, revision])

  const dayMap = new Map((calendar?.days ?? []).map(day => [day.date, day]))
  const [year, monthNumber] = month.split('-').map(Number)
  const firstWeekday = (new Date(Date.UTC(year, monthNumber - 1, 1)).getUTCDay() + 6) % 7
  const monthLabel = new Intl.DateTimeFormat('en-GB', {
    month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)))
  const tonesPresent = [...new Set((calendar?.days ?? []).map(day => calendarTone(day.state)))]

  return (
    <section className="savings-form-card" aria-labelledby="savings-calendar-title">
      <div className="savings-calendar-heading">
        <h2 className="savings-card-title" id="savings-calendar-title">
          <CalendarDays size={19} aria-hidden="true" /> Calendar
        </h2>
        <div className="savings-calendar-nav">
          <button
            type="button" aria-label="Previous month"
            onClick={() => setMonth(current => shiftMonth(current, -1))}
          >
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <strong>{monthLabel}</strong>
          <button
            type="button" aria-label="Next month"
            onClick={() => setMonth(current => shiftMonth(current, 1))}
          >
            <ChevronRight size={20} aria-hidden="true" />
          </button>
        </div>
      </div>

      {error && (
        <p className="auth-error savings-notice" role="alert">{error}{' '}
          <button type="button" className="auth-text-action" onClick={() => setRevision(value => value + 1)}>
            Retry
          </button>
        </p>
      )}
      {!calendar && !error && <SavingsCalendarSkeleton firstWeekday={firstWeekday} days={days} />}
      {calendar && (
        <>
          <div className="savings-calendar-grid" role="grid" aria-label={`Savings in ${monthLabel}`}>
            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day => (
              <span key={day} className="savings-calendar-weekday" aria-hidden="true">{day}</span>
            ))}
            {Array.from({ length: firstWeekday }, (_, index) => (
              <span key={`blank-${index}`} className="savings-calendar-blank" aria-hidden="true" />
            ))}
            {Array.from({ length: days }, (_, index) => {
              const date = `${month}-${String(index + 1).padStart(2, '0')}`
              const day = dayMap.get(date)
              const tone = day ? calendarTone(day.state) : 'neutral'
              const stateLabel = day ? humaniseSavingsValue(day.state, toneLabels[tone]) : 'No contribution recorded'
              const savedLabel = day && !isZeroMoney(day.saved)
                ? `, saved ${planMoney(day.saved, plan.currency)}`
                : ''
              const countLabel = day && Number(day.contributionCount) > 0
                ? `, ${day.contributionCount} ${Number(day.contributionCount) === 1 ? 'contribution' : 'contributions'}`
                : ''
              const cellLabel = `${planDate(date)}: ${stateLabel}${savedLabel}${countLabel}`
              return (
                <span
                  key={date} role="gridcell" className="savings-calendar-day" data-tone={tone}
                  data-today={date === (calendar.localDate || today) || undefined}
                  aria-label={cellLabel} title={cellLabel}
                >
                  <strong>{index + 1}</strong>
                  <span
                    className="savings-calendar-dot" data-tone={tone}
                    data-quiet={quietTones.includes(tone) || undefined} aria-hidden="true"
                  />
                </span>
              )
            })}
          </div>

          {toneOrder.some(tone => tonesPresent.includes(tone)) && (
            <ul className="savings-calendar-legend" aria-label="Calendar legend">
              {toneOrder.filter(tone => tonesPresent.includes(tone)).map(tone => (
                <li key={tone}>
                  <span className="savings-calendar-dot" data-tone={tone} aria-hidden="true" />
                  {toneLabels[tone]}
                </li>
              ))}
            </ul>
          )}

          {calendar.periods.length > 0 && (
            <div className="savings-periods">
              <h4>{frequencyLabel(plan.frequency)} periods</h4>
              <ul>
                {calendar.periods.map(period => (
                  <li key={`${period.start}-${period.end}`}>
                    <span>
                      {planDate(period.start)}
                      {period.end !== period.start && <> – {planDate(period.end)}</>}
                    </span>
                    <span className="savings-period-outcome">
                      <span>{humaniseSavingsValue(period.outcome)}</span>
                      <strong>{planMoney(period.saved, plan.currency)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  )
}
