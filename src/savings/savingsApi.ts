import { accountRequest } from '../auth/session'
import { parseExactDecimals, type Currency } from '../expenses/expenseApi'
import { minorUnits } from '../expenses/fundingApi'

/*
 * Batch 6 Savings wire literals.
 *
 * The published OpenAPI schema types `type`, `frequency`, `status` and the
 * calendar state/outcome fields as plain strings and does not enumerate the
 * accepted values. The literals below are the proposed values from the
 * Batch 6 frontend handoff and MUST be confirmed against the authoritative
 * backend handoff or authenticated Swagger during QA before release.
 * They are centralised here so confirmation is a one-place change.
 * Reading is tolerant: display helpers recognise plausible variants and
 * humanise unknown server strings instead of breaking.
 */
export const savingsTypeWire = {
  target: 'target_based',
  general: 'general',
} as const
export type SavingsKind = keyof typeof savingsTypeWire

export const savingsFrequencies = [
  { wire: 'daily', label: 'Daily' },
  { wire: 'weekly', label: 'Weekly' },
  { wire: 'monthly', label: 'Monthly' },
  { wire: 'flexible', label: 'Flexible' },
] as const
export type SavingsFrequency = typeof savingsFrequencies[number]['wire']

export const savingsKindLabels: Record<SavingsKind, string> = {
  target: 'Target-Based Savings',
  general: 'General Savings',
}

export type SavingsReminder = {
  enabled: boolean
  allowedByPreferences: boolean
  eligibleNow: boolean
  localTime: string
  timezone: string
  state: string
  dueDate: string | null
  dueAt: string | null
  currentPeriod: unknown
  lastClosedPeriod: unknown
}

export type SavingsPlan = {
  id: string
  clientSubmissionId: string
  type: string
  name: string
  currency: Currency
  frequency: string
  startDate: string
  targetAmount: string | null
  targetDate: string | null
  expectedContributionAmount: string | null
  initialSavedAmount: string
  totalSaved: string
  contributionCount: number | string
  status: string
  remainingToTarget: string | null
  progressPercent: number | string | null
  completedOn: string | null
  daysRemaining: number | string | null
  deadlinePassed: boolean
  completedLate: boolean
  suggestedContribution: string | null
  remainingScheduledPeriods: number | string | null
  reminder: SavingsReminder
  createdAt: string
}

export type SavingsPlanDraft = {
  clientSubmissionId: string
  type: string
  name: string
  currency: Currency
  startDate: string
  frequency: string
  targetAmount: string | null
  targetDate: string | null
  expectedContributionAmount: string | null
  initialSavedAmount: string | null
  reminderTime: string | null
}

export type SavingsContribution = {
  id: string
  planId: string
  clientSubmissionId: string
  amount: string
  contributionDate: string
  notes: string | null
  createdAt: string
}

export type SavingsContributionDraft = {
  clientSubmissionId: string
  amount: string
  contributionDate: string
  notes: string | null
}

export type SavingsCalendarDay = {
  date: string
  saved: string
  contributionCount: number | string
  state: string
}

export type SavingsCalendarPeriod = {
  start: string
  end: string
  saved: string
  outcome: string
}

export type SavingsCalendar = {
  from: string
  to: string
  localDate: string
  timezone: string
  days: SavingsCalendarDay[]
  periods: SavingsCalendarPeriod[]
}

export type SavingsPage<T> = {
  items: T[]
  page: number | string
  pageSize: number | string
  totalCount: number | string
}

export const savingsPlansPath = '/api/savings/plans'
export const savingsPlanPath = (id: string) => `${savingsPlansPath}/${encodeURIComponent(id)}`
export const savingsContributionsPath = (id: string) => `${savingsPlanPath(id)}/contributions`

const moneyFields = [
  '"targetAmount"', '"expectedContributionAmount"', '"initialSavedAmount"', '"totalSaved"',
  '"remainingToTarget"', '"suggestedContribution"', '"amount"', '"saved"',
  '"initialSaved"', '"contributions"',
] as const

function parseSavings(text: string): unknown {
  return parseExactDecimals(text, moneyFields)
}

/** Serialise money fields as exact JSON numbers (never via float rounding). */
function serializeSavings(fields: readonly string[]) {
  return (body: object) => {
    const entries = Object.entries(body as Record<string, unknown>).map(([key, value]) => {
      if (fields.includes(key) && typeof value === 'string') {
        if (!/^-?\d+(?:\.\d{1,2})?$/.test(value)) throw new Error(`Invalid savings amount: ${key}`)
        return `${JSON.stringify(key)}:${value}`
      }
      return `${JSON.stringify(key)}:${JSON.stringify(value)}`
    })
    return `{${entries.join(',')}}`
  }
}

const planPageSize = 20

/**
 * Read every plan of one type, across all pages. The summary endpoint is
 * currency-scoped but not type-scoped, so category totals are aggregated
 * from this complete filtered list with exact decimal arithmetic.
 */
export async function readAllSavingsPlans(kind: SavingsKind, signal: AbortSignal): Promise<SavingsPlan[]> {
  const plans: SavingsPlan[] = []
  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams({
      Type: savingsTypeWire[kind], Page: String(page), PageSize: String(planPageSize),
    })
    const result = await accountRequest<SavingsPage<SavingsPlan>>(
      `${savingsPlansPath}?${query}`, { method: 'GET', signal, parse: parseSavings },
    )
    plans.push(...result.items)
    if (plans.length >= Number(result.totalCount)) return plans
    if (!result.items.length) throw new Error('Incomplete savings plan results')
  }
}

export type SavingsSummary = {
  currency: Currency
  totalSaved: string
  initialSaved: string
  contributions: string
  planCount: number | string
  activeCount: number | string
  upcomingCount: number | string
  overdueCount: number | string
  completedCount: number | string
  otherCurrenciesPresent: boolean
}

/**
 * Currency-scoped totals across every plan (both types, completed included).
 * Omit `currency` to let the backend apply the account preference.
 */
export function readSavingsSummary(currency: Currency | undefined, signal: AbortSignal) {
  const query = currency ? `?${new URLSearchParams({ currency })}` : ''
  return accountRequest<SavingsSummary>(`/api/savings/summary${query}`, {
    method: 'GET', signal, parse: parseSavings,
  })
}

export function readSavingsPlan(id: string, signal?: AbortSignal) {
  return accountRequest<SavingsPlan>(savingsPlanPath(id), { method: 'GET', signal, parse: parseSavings })
}

export function createSavingsPlan(draft: SavingsPlanDraft) {
  return accountRequest<SavingsPlan>(savingsPlansPath, {
    method: 'POST',
    body: draft,
    parse: parseSavings,
    serialize: serializeSavings(['targetAmount', 'expectedContributionAmount', 'initialSavedAmount']),
  })
}

export function recordSavingsContribution(planId: string, draft: SavingsContributionDraft) {
  return accountRequest<SavingsContribution>(savingsContributionsPath(planId), {
    method: 'POST',
    body: draft,
    parse: parseSavings,
    serialize: serializeSavings(['amount']),
  })
}

export function readSavingsContributions(
  planId: string,
  filters: { from?: string; to?: string; page: number },
  signal: AbortSignal,
) {
  const query = new URLSearchParams({ Page: String(filters.page), PageSize: '20' })
  if (filters.from) query.set('From', filters.from)
  if (filters.to) query.set('To', filters.to)
  return accountRequest<SavingsPage<SavingsContribution>>(
    `${savingsContributionsPath(planId)}?${query}`, { method: 'GET', signal, parse: parseSavings },
  )
}

export function readSavingsCalendar(planId: string, from: string, to: string, signal: AbortSignal) {
  const query = new URLSearchParams({ from, to })
  return accountRequest<SavingsCalendar>(
    `${savingsPlanPath(planId)}/calendar?${query}`, { method: 'GET', signal, parse: parseSavings },
  )
}

export function updateSavingsReminderTime(planId: string, reminderTime: string) {
  return accountRequest<SavingsReminder>(`${savingsPlanPath(planId)}/reminder-time`, {
    method: 'PUT', body: { reminderTime }, parse: parseSavings,
  })
}

/** Recognise the plan kind from a server type string, tolerating variants. */
export function savingsKindOf(type: string): SavingsKind | undefined {
  const normalized = type.toLowerCase().replace(/[^a-z]/g, '')
  if (normalized === 'targetbased' || normalized === 'target') return 'target'
  if (normalized === 'general') return 'general'
  return undefined
}

/** Human-readable label for a server string, with a safe unknown fallback. */
export function humaniseSavingsValue(value: string | null | undefined, fallback = '—'): string {
  if (!value) return fallback
  const spaced = value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  if (!spaced) return fallback
  return spaced.charAt(0).toUpperCase() + spaced.slice(1)
}

export function frequencyLabel(frequency: string): string {
  const known = savingsFrequencies.find(item => item.wire === frequency.toLowerCase())
  return known?.label ?? humaniseSavingsValue(frequency)
}

export function statusLabel(plan: SavingsPlan): string {
  if (plan.completedLate) return 'Completed late'
  return humaniseSavingsValue(plan.status, 'Active')
}

/** Exact decimal addition of money strings, returned as a 2dp string. */
export function addMoneyAmounts(amounts: readonly string[]): string {
  const total = amounts.reduce((sum, amount) => sum + minorUnits(amount), 0n)
  return minorUnitsToMoney(total)
}

export function subtractMoneyAmounts(left: string, right: string): string {
  return minorUnitsToMoney(minorUnits(left) - minorUnits(right))
}

function minorUnitsToMoney(units: bigint): string {
  const negative = units < 0n
  const abs = negative ? -units : units
  return `${negative ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`
}

export function isZeroMoney(amount: string): boolean {
  return minorUnits(amount) === 0n
}

/** Progress percent for display: server value when present, else exact ratio. */
export function progressPercentOf(plan: SavingsPlan): number | undefined {
  if (plan.progressPercent != null && Number.isFinite(Number(plan.progressPercent))) {
    return Number(plan.progressPercent)
  }
  if (!plan.targetAmount || isZeroMoney(plan.targetAmount)) return undefined
  const saved = minorUnits(plan.totalSaved)
  const target = minorUnits(plan.targetAmount)
  if (target <= 0n) return undefined
  return Number((saved * 10000n) / target) / 100
}

export function formatProgressPercent(percent: number): string {
  return `${Number.isInteger(percent) ? percent : percent.toFixed(percent < 10 ? 2 : 1).replace(/\.?0+$/, '')}%`
}

export function formatReminderTime(localTime: string | null | undefined): string {
  const match = localTime?.match(/^(\d{1,2}):(\d{2})/)
  if (!match) return localTime ?? ''
  const hour = Number(match[1])
  const suffix = hour >= 12 ? 'PM' : 'AM'
  return `${hour % 12 || 12}:${match[2]} ${suffix}`
}
