import { accountRequest } from '../auth/session'
import { currencies, type Currency } from '../expenses/expenseApi'
import { planDate, planMoney } from '../budgets/spendingPlanApi'

/**
 * Batch 7 Phase 1 — notifications inbox.
 *
 * The backend generates inbox rows itself (on financial writes and from its
 * scheduler); the frontend only reads them, marks them read, and renders
 * local copy per `kind`. `POST /api/notifications/sync` is deliberately not
 * called anywhere in this phase.
 */

export type NotificationSummary = {
  from: string
  through: string
  income: string
  expenses: string
  net: string
  savingsContributions: string
}

export type InboxItem = {
  id: string
  kind: string
  periodDate: string
  currency: string | null
  milestone: number | null
  createdAt: string
  readAt: string | null
  savingsPlanId: string | null
  reminderId: string | null
  deepLink: string
  summary: NotificationSummary | null
}

export type InboxPage = {
  items: InboxItem[]
  page: number
  pageSize: number
  hasMore: boolean
}

export const notificationsPath = '/api/notifications'
export const notificationReadPath = (id: string) =>
  `${notificationsPath}/${encodeURIComponent(id)}/read`

export const INBOX_PAGE_SIZE = 20

export function readNotificationsPage(
  page: number,
  unreadOnly: boolean,
  signal?: AbortSignal,
  pageSize = INBOX_PAGE_SIZE,
) {
  const query = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
    unreadOnly: String(unreadOnly),
  })
  return accountRequest<InboxPage>(`${notificationsPath}?${query}`, { method: 'GET', signal })
}

export type UnreadBadge = { count: number; capped: boolean }

/**
 * There is no count endpoint. Read one large unread page: the count is exact
 * below 100, and `capped` (rendered "99+") once a full page comes back with
 * more behind it — a partial count is never presented as exact.
 */
export async function readUnreadBadge(signal?: AbortSignal): Promise<UnreadBadge> {
  const result = await readNotificationsPage(1, true, signal, 100)
  return { count: result.items.length, capped: result.hasMore && result.items.length >= 100 }
}

export function markNotificationRead(id: string) {
  return accountRequest<void>(notificationReadPath(id), { method: 'PUT' })
}

/** Find one notification by walking inbox pages; null when it is not in this account's inbox. */
export async function findNotification(id: string, signal?: AbortSignal): Promise<InboxItem | null> {
  for (let page = 1; page <= 20; page += 1) {
    const result = await readNotificationsPage(page, false, signal, 100)
    const found = result.items.find(item => item.id === id)
    if (found) return found
    if (!result.hasMore || !result.items.length) return null
  }
  return null
}

const savingsKinds = new Set([
  'savings_reminder', 'savings_missed', 'savings_partial', 'savings_milestone', 'savings_completed',
])
const personalKinds = new Set(['personal_upcoming', 'personal_overdue'])

export type NotificationFamily = 'savings' | 'personal' | 'summary' | 'alert' | 'prompt' | 'update'

export function notificationFamily(kind: string): NotificationFamily {
  if (savingsKinds.has(kind)) return 'savings'
  if (personalKinds.has(kind)) return 'personal'
  if (kind === 'end_of_day_summary' || kind === 'weekly_summary') return 'summary'
  if (kind.endsWith('_approaching') || kind.endsWith('_reached') || kind.endsWith('_exceeded')
    || kind === 'remaining_balance' || kind === 'streak_milestone') return 'alert'
  if (kind.endsWith('_reminder') || kind === 'financial_check_in') return 'prompt'
  return 'update'
}

export function isSavingsNotification(item: InboxItem) {
  return savingsKinds.has(item.kind) && Boolean(item.savingsPlanId)
}

export function isPersonalNotification(item: InboxItem) {
  return personalKinds.has(item.kind)
}

function money(amount: string, currency: string | null) {
  return currency && (currencies as readonly string[]).includes(currency)
    ? planMoney(amount, currency as Currency)
    : `${currency ?? ''} ${amount}`.trim()
}

function summaryLine(item: InboxItem) {
  const summary = item.summary
  if (!summary) return planDate(item.periodDate)
  return `Income ${money(summary.income, item.currency)} · Expenses ${money(summary.expenses, item.currency)}`
    + ` · Net ${money(summary.net, item.currency)}`
}

export type NotificationCopy = { title: string; body: string }

/** Local copy per kind; the API sends no title or body. Unknown kinds get a generic label. */
export function notificationCopy(item: InboxItem): NotificationCopy {
  const date = planDate(item.periodDate)
  switch (item.kind) {
    case 'income_reminder':
      return { title: 'Income reminder', body: 'Time to record income you received today.' }
    case 'expense_reminder':
      return { title: 'Expense reminder', body: 'Time to record what you spent today.' }
    case 'financial_check_in':
      return { title: 'Financial check-in', body: 'Take a moment to review today’s spending.' }
    case 'end_of_day_summary':
      return { title: 'End-of-day summary', body: summaryLine(item) }
    case 'weekly_summary':
      return {
        title: 'Weekly spending report',
        body: item.summary
          ? `${planDate(item.summary.from)} – ${planDate(item.summary.through)} · ${summaryLine(item)}`
          : date,
      }
    case 'daily_approaching':
      return { title: 'Daily allowance approaching limit', body: 'You’ve used at least 80% of today’s allowance.' }
    case 'daily_reached':
      return { title: 'Daily allowance reached', body: 'You’ve spent exactly today’s allowance.' }
    case 'daily_exceeded':
      return { title: 'Daily allowance exceeded', body: 'You’ve spent more than today’s allowance.' }
    case 'monthly_approaching':
      return { title: 'Monthly budget approaching limit', body: 'You’ve used at least 80% of this month’s budget.' }
    case 'monthly_reached':
      return { title: 'Monthly budget reached', body: 'You’ve spent exactly this month’s budget.' }
    case 'monthly_exceeded':
      return { title: 'Monthly budget exceeded', body: 'You’ve spent more than this month’s budget.' }
    case 'remaining_balance':
      return { title: 'Allowance remaining', body: 'You still have some of today’s allowance left.' }
    case 'streak_milestone':
      return {
        title: 'Spending streak milestone',
        body: item.milestone ? `${item.milestone}-day streak — keep it going.` : 'Your spending streak hit a milestone.',
      }
    case 'savings_reminder':
      return { title: 'Savings contribution due', body: 'A contribution is due for your savings plan.' }
    case 'savings_missed':
      return { title: 'Savings contribution missed', body: 'No contribution was recorded for the last period.' }
    case 'savings_partial':
      return { title: 'Partial savings contribution', body: 'Your last contribution was below the expected amount.' }
    case 'savings_milestone':
      return {
        title: 'Savings milestone reached',
        body: item.milestone ? `You’ve reached ${item.milestone}% of your target.` : 'Your savings hit a new milestone.',
      }
    case 'savings_completed':
      return { title: 'Savings goal completed', body: 'You’ve reached 100% of your target. Well done.' }
    case 'personal_upcoming':
      return { title: 'Reminder coming up', body: `Due ${date}.` }
    case 'personal_overdue':
      return { title: 'Reminder overdue', body: `Was due ${date}.` }
    default:
      return { title: 'Daily Pace update', body: date }
  }
}

const timeFormatter = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true })
const dayFormatter = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' })
const fullFormatter = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
})

/** Short recency label from `createdAt`; the full timestamp stays available via `title`. */
export function notificationTime(createdAt: string, now = Date.now()) {
  const time = Date.parse(createdAt)
  if (!Number.isFinite(time)) return { label: '', title: createdAt }
  const title = fullFormatter.format(time)
  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 1) return { label: 'Now', title }
  if (minutes < 60) return { label: `${minutes}m`, title }
  const hours = Math.floor(minutes / 60)
  const startOfToday = new Date(now).setHours(0, 0, 0, 0)
  if (time >= startOfToday) return { label: hours < 12 ? `${hours}h` : timeFormatter.format(time), title }
  if (time >= startOfToday - 86_400_000) return { label: 'Yesterday', title }
  return { label: dayFormatter.format(time), title }
}

export function summaryFigures(item: InboxItem) {
  const summary = item.summary
  if (!summary) return []
  return [
    { label: 'Income', value: money(summary.income, item.currency), negative: false },
    { label: 'Expenses', value: money(summary.expenses, item.currency), negative: false },
    { label: 'Net', value: money(summary.net, item.currency), negative: summary.net.startsWith('-') },
    { label: 'Savings contributions', value: money(summary.savingsContributions, item.currency), negative: false },
  ]
}
