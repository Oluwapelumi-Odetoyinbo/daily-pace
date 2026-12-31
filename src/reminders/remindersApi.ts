import { accountRequest } from '../auth/session'
import { planDate } from '../budgets/spendingPlanApi'

/**
 * Batch 7 Phase 3 — personal reminders.
 *
 * The backend scheduler owns upcoming/overdue alert generation; the frontend
 * manages the reminders themselves. `date` is the original anchor and
 * `occurrence` the next due date — always render the server response after
 * edits and completions, since overdue recurring completions can skip
 * intervening occurrences.
 */

export type ReminderRecurrence = 'once' | 'daily' | 'weekly' | 'monthly'

export type Reminder = {
  id: string
  title: string
  date: string
  time: string
  timezone: string
  recurrence: ReminderRecurrence
  leadMinutes: number
  occurrence: string
  occurrenceId: string | null
  dueAt: string
  completedAt: string | null
}

export type ReminderDraft = {
  title: string
  date: string
  time: string
  timezone: string
  recurrence: ReminderRecurrence
  leadMinutes: number
}

export type ReminderPage = {
  items: Reminder[]
  page: number
  pageSize: number
  hasMore: boolean
}

export const remindersPath = '/api/reminders'
export const reminderPath = (id: string) => `${remindersPath}/${encodeURIComponent(id)}`
export const REMINDERS_PAGE_SIZE = 20

export const recurrenceLabels: Record<ReminderRecurrence, string> = {
  once: 'Once',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
}

export const leadOptions = [5, 15, 30, 60, 120, 360, 720]

export function leadLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min before`
  if (minutes === 60) return '1 hour before'
  if (minutes % 60 === 0) return `${minutes / 60} hours before`
  return `${minutes} min before`
}

export function readRemindersPage(page: number, signal?: AbortSignal, pageSize = REMINDERS_PAGE_SIZE) {
  const query = new URLSearchParams({ page: String(page), pageSize: String(pageSize) })
  return accountRequest<ReminderPage>(`${remindersPath}?${query}`, { method: 'GET', signal })
}

export function readReminder(id: string, signal?: AbortSignal) {
  return accountRequest<Reminder>(reminderPath(id), { method: 'GET', signal })
}

export function createReminder(draft: ReminderDraft) {
  return accountRequest<Reminder>(remindersPath, { method: 'POST', body: { ...draft } })
}

export function updateReminder(id: string, draft: ReminderDraft) {
  return accountRequest<Reminder>(reminderPath(id), { method: 'PUT', body: { ...draft } })
}

export function completeReminder(reminder: Reminder) {
  const query = reminder.occurrenceId
    ? `?occurrenceId=${encodeURIComponent(reminder.occurrenceId)}`
    : ''
  return accountRequest<Reminder>(`${reminderPath(reminder.id)}/complete${query}`, { method: 'PUT' })
}

export function deleteReminder(id: string) {
  return accountRequest<void>(reminderPath(id), { method: 'DELETE' })
}

/** Account timezone for new-reminder defaults; null when unavailable. */
export async function readAccountTimezone(signal?: AbortSignal): Promise<string | null> {
  try {
    const preferences = await accountRequest<{ timezone?: string }>(
      '/api/users/me/preferences', { method: 'GET', signal },
    )
    return preferences.timezone || null
  } catch {
    return null
  }
}

/** "9:00 AM" from a 24-hour HH:mm string; the raw value when malformed. */
export function reminderTimeLabel(time: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(time)
  if (!match) return time
  const hours = Number(match[1])
  const suffix = hours < 12 ? 'AM' : 'PM'
  return `${hours % 12 || 12}:${match[2]} ${suffix}`
}

const weekdayFormatter = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: 'UTC' })

/** "Sat 31 Jan 2027" from an ISO date string, without UTC-midnight drift. */
export function reminderDateLabel(date: string) {
  const parsed = new Date(`${date}T12:00:00Z`)
  if (!Number.isFinite(parsed.getTime())) return date
  return `${weekdayFormatter.format(parsed)} ${planDate(date)}`
}

/** Today's ISO date in the given timezone. */
export function todayInTimezone(timezone: string) {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date())
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date())
  }
}

function shiftDate(date: string, days: number) {
  const parsed = new Date(`${date}T12:00:00Z`)
  parsed.setUTCDate(parsed.getUTCDate() + days)
  return parsed.toISOString().slice(0, 10)
}

export type ReminderStatus =
  | 'completed' | 'overdue' | 'due' | 'today' | 'tomorrow' | 'upcoming'

/**
 * QA (Batch 7): a reminder at its scheduled time is "due now", not
 * instantly "overdue". It only becomes overdue once this grace window
 * passes uncompleted.
 */
export const REMINDER_DUE_GRACE_MS = 30 * 60 * 1000

export function reminderStatus(reminder: Reminder, now = Date.now()): ReminderStatus {
  if (reminder.completedAt) return 'completed'
  const due = Date.parse(reminder.dueAt)
  if (Number.isFinite(due) && due <= now) {
    return now < due + REMINDER_DUE_GRACE_MS ? 'due' : 'overdue'
  }
  const today = todayInTimezone(reminder.timezone)
  if (reminder.occurrence === today) return 'today'
  if (reminder.occurrence === shiftDate(today, 1)) return 'tomorrow'
  return 'upcoming'
}

export function isValidTimezone(timezone: string) {
  try {
    Intl.DateTimeFormat('en-GB', { timeZone: timezone })
    return true
  } catch {
    return false
  }
}
