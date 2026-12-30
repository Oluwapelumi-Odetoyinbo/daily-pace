import { useCallback, useEffect, useRef, useState } from 'react'
import {
  AlarmClock, Bell, ChartColumn, ChevronRight, Clock, PiggyBank, TriangleAlert, type LucideIcon,
} from 'lucide-react'
import { ApiError } from '../auth/session'
import { failureMessage } from '../auth/accountFlows'
import { planDate } from '../budgets/spendingPlanApi'
import { SkeletonBar, SkeletonSection } from '../Skeleton'
import {
  findNotification, isPersonalNotification, isSavingsNotification, markNotificationRead,
  notificationCopy, notificationFamily, notificationTime, readNotificationsPage, summaryFigures,
  type InboxItem, type NotificationFamily,
} from './notificationsApi'
import './notifications.css'

export type NotificationAction =
  | 'add-income' | 'add-expense' | 'home' | 'allowance' | 'budgets' | 'transactions' | 'reminders'

export type NotificationsHeader = {
  title: string
  backLabel: string
  onBack: (() => void) | null
}

type Tab = 'all' | 'unread'
type ListState = { items: InboxItem[]; page: number; hasMore: boolean; loaded: boolean }

const emptyList: ListState = { items: [], page: 0, hasMore: false, loaded: false }
const familyIcons: Record<NotificationFamily, LucideIcon> = {
  savings: PiggyBank,
  personal: AlarmClock,
  summary: ChartColumn,
  alert: TriangleAlert,
  prompt: Clock,
  update: Bell,
}

function inboxFailure(failure: unknown) {
  if (failure instanceof ApiError && failure.status === 429) {
    return failure.retryAfter
      ? `Too many attempts. Wait ${failure.retryAfter} seconds before trying again.`
      : 'Too many attempts. Wait before trying again.'
  }
  return failureMessage(failure, 'Notifications could not be loaded.', 'Notifications could not be loaded.')
}

export function NotificationsWorkspace({
  visible, financeRevision, pushRevision = 0, refreshBadge, onOpenSavingsPlan, onOpenReminders, onAction,
  resolveRequest, onHeaderChange,
}: {
  visible: boolean
  financeRevision: number
  pushRevision?: number
  refreshBadge: () => void
  onOpenSavingsPlan: (planId: string) => void
  onOpenReminders: (reminderId?: string) => void
  onAction?: (action: NotificationAction) => void
  resolveRequest?: { id: string; nonce: number } | null
  onHeaderChange?: (header: NotificationsHeader | null) => void
}) {
  const [tab, setTab] = useState<Tab>('all')
  const [lists, setLists] = useState<Record<Tab, ListState>>({ all: emptyList, unread: emptyList })
  const [loading, setLoading] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [markingVisible, setMarkingVisible] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [detail, setDetail] = useState<InboxItem | null>(null)

  const visibleRef = useRef(visible)
  visibleRef.current = visible
  const tabRef = useRef(tab)
  tabRef.current = tab
  const listsRef = useRef(lists)
  listsRef.current = lists
  const requestSeq = useRef(0)
  const controllerRef = useRef<AbortController | null>(null)
  const queuedRefresh = useRef<'replace' | 'merge' | null>(null)
  const failures = useRef(0)
  const nextRetryAt = useRef(0)
  const wasVisible = useRef(false)
  const lastFinanceRevision = useRef(financeRevision)
  const lastPushRevision = useRef(pushRevision)
  const staleWhileHidden = useRef(false)
  const resolvedNonce = useRef(0)

  const loadFirst = useCallback(async (target: Tab, mode: 'replace' | 'merge') => {
    if (controllerRef.current) {
      // Coalesce: remember the strongest pending refresh and run it after.
      queuedRefresh.current = queuedRefresh.current === 'replace' ? 'replace' : mode
      return
    }
    const controller = new AbortController()
    controllerRef.current = controller
    const seq = ++requestSeq.current
    if (!listsRef.current[target].loaded) setLoading(true)
    try {
      const result = await readNotificationsPage(1, target === 'unread', controller.signal)
      if (controller.signal.aborted || seq !== requestSeq.current) return
      failures.current = 0
      nextRetryAt.current = 0
      setError('')
      setLists(current => {
        const existing = current[target]
        const freshIds = new Set(result.items.map(item => item.id))
        const kept = mode === 'merge'
          ? existing.items.filter(item => !freshIds.has(item.id)
            && (target === 'all' || !item.readAt))
          : []
        return {
          ...current,
          [target]: {
            items: [...result.items, ...kept],
            page: mode === 'merge' ? Math.max(existing.page, 1) : 1,
            hasMore: mode === 'merge' && kept.length ? existing.hasMore : result.hasMore,
            loaded: true,
          },
        }
      })
    } catch (failure) {
      if (controller.signal.aborted || seq !== requestSeq.current) return
      failures.current += 1
      nextRetryAt.current = Date.now() + Math.min(300_000, 60_000 * 2 ** (failures.current - 1))
      setError(inboxFailure(failure))
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (seq === requestSeq.current) setLoading(false)
      const queued = queuedRefresh.current
      queuedRefresh.current = null
      if (queued && visibleRef.current) void loadFirst(tabRef.current, queued)
    }
  }, [])

  // Bell open / first show: refresh page one (replace after writes that
  // happened while hidden, merge otherwise so loaded pages survive).
  useEffect(() => {
    if (visible && !wasVisible.current) {
      const mode = staleWhileHidden.current || !listsRef.current[tabRef.current].loaded
        ? 'replace' : 'merge'
      staleWhileHidden.current = false
      void loadFirst(tabRef.current, mode)
    }
    wasVisible.current = visible
  }, [visible, loadFirst])

  // Financial writes elsewhere: invalidate and refetch page one + badge.
  useEffect(() => {
    if (financeRevision === lastFinanceRevision.current) return
    lastFinanceRevision.current = financeRevision
    if (visibleRef.current) void loadFirst(tabRef.current, 'replace')
    else staleWhileHidden.current = true
  }, [financeRevision, loadFirst])

  // A device push arrived or was tapped (service worker message): merge
  // page one so loaded pages survive; hidden inbox refreshes on open.
  useEffect(() => {
    if (pushRevision === lastPushRevision.current) return
    lastPushRevision.current = pushRevision
    if (visibleRef.current) void loadFirst(tabRef.current, 'merge')
    else staleWhileHidden.current = true
  }, [pushRevision, loadFirst])

  // Focus, reconnect and a 60s visible-only tick. Pauses hidden/offline and
  // backs off after errors; last good data stays on screen throughout.
  useEffect(() => {
    if (!visible) return
    const refresh = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      if (Date.now() < nextRetryAt.current) return
      void loadFirst(tabRef.current, 'merge')
      refreshBadge()
    }
    const timer = window.setInterval(refresh, 60_000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
    }
  }, [visible, loadFirst, refreshBadge])

  useEffect(() => () => {
    controllerRef.current?.abort()
    onHeaderChange?.(null)
  }, [onHeaderChange])

  // Shell header: detail drives title + back-to-list, list uses the default.
  useEffect(() => {
    if (!onHeaderChange) return
    onHeaderChange(detail
      ? {
          title: notificationCopy(detail).title,
          backLabel: 'Back to Notifications',
          onBack: () => setDetail(null),
        }
      : null)
  }, [detail, onHeaderChange])

  const applyReadState = useCallback((id: string, readAt: string | null, removeFromUnread = false) => {
    setLists(current => ({
      all: {
        ...current.all,
        items: current.all.items.map(item => item.id === id ? { ...item, readAt } : item),
      },
      unread: {
        ...current.unread,
        items: removeFromUnread
          ? current.unread.items.filter(item => item.id !== id)
          : current.unread.items.map(item => item.id === id ? { ...item, readAt } : item),
      },
    }))
    setDetail(current => current?.id === id ? { ...current, readAt } : current)
  }, [])

  const markRead = useCallback(async (item: InboxItem) => {
    if (item.readAt) return true
    applyReadState(item.id, new Date().toISOString())
    try {
      await markNotificationRead(item.id)
      applyReadState(item.id, new Date().toISOString(), true)
      refreshBadge()
      return true
    } catch {
      applyReadState(item.id, null)
      setMessage('That notification could not be marked as read. Try again.')
      refreshBadge()
      return false
    }
  }, [applyReadState, refreshBadge])

  // Deep link /notifications/:id — resolve from the inbox (walking pages if
  // needed) and only mark read once the item is confirmed in this account.
  useEffect(() => {
    if (!resolveRequest || resolveRequest.nonce === resolvedNonce.current) return
    resolvedNonce.current = resolveRequest.nonce
    const controller = new AbortController()
    setTab('all')
    void (async () => {
      const known = listsRef.current.all.items.find(item => item.id === resolveRequest.id)
        ?? listsRef.current.unread.items.find(item => item.id === resolveRequest.id)
      try {
        const item = known ?? await findNotification(resolveRequest.id, controller.signal)
        if (controller.signal.aborted) return
        if (!item) {
          setMessage('That notification isn’t available in your inbox.')
          return
        }
        setDetail(item)
        void markRead(item)
      } catch {
        if (!controller.signal.aborted) setMessage('That notification could not be opened. Try again.')
      }
    })()
    return () => controller.abort()
  }, [resolveRequest, markRead])

  if (!visible) return null

  const list = lists[tab]
  const unreadVisible = list.items.filter(item => !item.readAt)

  function selectTab(next: Tab) {
    if (next === tab) return
    setTab(next)
    setDetail(null)
    setMessage('')
    void loadFirst(next, lists[next].loaded ? 'merge' : 'replace')
  }

  async function loadMore() {
    if (loadingMore || !list.hasMore) return
    setLoadingMore(true)
    try {
      const result = await readNotificationsPage(list.page + 1, tab === 'unread')
      setLists(current => {
        const existing = current[tab]
        const seen = new Set(existing.items.map(item => item.id))
        return {
          ...current,
          [tab]: {
            ...existing,
            items: [...existing.items, ...result.items.filter(item => !seen.has(item.id))],
            page: result.page,
            hasMore: result.hasMore,
          },
        }
      })
      setError('')
    } catch (failure) {
      setError(inboxFailure(failure))
    } finally {
      setLoadingMore(false)
    }
  }

  async function markVisibleAsRead() {
    if (markingVisible || !unreadVisible.length) return
    setMarkingVisible(true)
    setMessage('')
    const targets = [...unreadVisible]
    targets.forEach(item => applyReadState(item.id, new Date().toISOString()))
    let failed = 0
    let index = 0
    async function worker() {
      while (index < targets.length) {
        const item = targets[index]
        index += 1
        try {
          await markNotificationRead(item.id)
          applyReadState(item.id, new Date().toISOString(), true)
        } catch {
          failed += 1
          applyReadState(item.id, null)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, targets.length) }, worker))
    setMarkingVisible(false)
    if (failed) {
      setMessage(`${failed} notification${failed === 1 ? '' : 's'} could not be marked as read.`)
    }
    refreshBadge()
    void loadFirst(tab, 'replace')
  }

  function openItem(item: InboxItem) {
    void markRead(item)
    if (isSavingsNotification(item)) onOpenSavingsPlan(item.savingsPlanId!)
    else if (isPersonalNotification(item)) onOpenReminders(item.reminderId ?? undefined)
    else setDetail(item)
  }

  function detailAction(item: InboxItem): { label: string; run: () => void } | null {
    const go = (label: string, action: NotificationAction) =>
      onAction ? { label, run: () => onAction(action) } : null
    switch (item.kind) {
      case 'income_reminder': return go('Add income', 'add-income')
      case 'expense_reminder': return go('Add expense', 'add-expense')
      case 'financial_check_in':
      case 'streak_milestone': return go('Go to Home', 'home')
      case 'remaining_balance':
      case 'daily_approaching':
      case 'daily_reached':
      case 'daily_exceeded': return go('View allowance', 'allowance')
      case 'monthly_approaching':
      case 'monthly_reached':
      case 'monthly_exceeded': return go('View budget', 'budgets')
      case 'end_of_day_summary':
      case 'weekly_summary': return go('View transactions', 'transactions')
      case 'personal_upcoming':
      case 'personal_overdue':
        return {
          label: item.reminderId ? 'View reminder' : 'View reminders',
          run: () => onOpenReminders(item.reminderId ?? undefined),
        }
      default:
        return isSavingsNotification(item)
          ? { label: 'View plan', run: () => onOpenSavingsPlan(item.savingsPlanId!) }
          : null
    }
  }

  if (detail) {
    const copy = notificationCopy(detail)
    const Icon = familyIcons[notificationFamily(detail.kind)]
    const figures = summaryFigures(detail)
    const time = notificationTime(detail.createdAt)
    const action = detailAction(detail)
    const created = new Date(detail.createdAt)
    const createdDate = Number.isFinite(created.getTime())
      ? `${created.getFullYear()}-${String(created.getMonth() + 1).padStart(2, '0')}-${String(created.getDate()).padStart(2, '0')}`
      : ''
    const periodLine = detail.summary
      ? detail.summary.from === detail.summary.through
        ? planDate(detail.summary.from)
        : `${planDate(detail.summary.from)} – ${planDate(detail.summary.through)}`
      : detail.periodDate && detail.periodDate !== createdDate
        ? `For ${planDate(detail.periodDate)}`
        : ''
    return (
      <section className="notifications-workspace" aria-label="Notification detail">
        <article className="notification-detail-card">
          <div className="notification-detail-head">
            <span className="notification-icon" aria-hidden="true"><Icon size={20} /></span>
            <strong>{copy.title}</strong>
            <time dateTime={detail.createdAt} title={time.title}>{time.label}</time>
          </div>
          {figures.length === 0 && <p className="notification-detail-body">{copy.body}</p>}
          <p className="notification-detail-meta">
            <time dateTime={detail.createdAt}>{time.title}</time>
            {periodLine && <> · {periodLine}</>}
          </p>
          {figures.length > 0 && (
            <dl className="notification-figures">
              {figures.map(figure => (
                <div key={figure.label}>
                  <dt>{figure.label}</dt>
                  <dd data-over={figure.negative || undefined}>{figure.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {(action || !detail.readAt) && (
            <div className="notification-detail-actions">
              {action && (
                <button type="button" className="notification-action" onClick={() => {
                  void markRead(detail)
                  action.run()
                }}>
                  {action.label}
                </button>
              )}
              {!detail.readAt && (
                <button type="button" className="auth-text-action"
                  onClick={() => void markRead(detail)}>
                  Mark read
                </button>
              )}
            </div>
          )}
        </article>
        {message && <p className="auth-error" role="alert">{message}</p>}
      </section>
    )
  }

  return (
    <section className="notifications-workspace" aria-label="Notifications">
      <div className="notification-tabs" role="group" aria-label="Notification filter">
        {(['all', 'unread'] as Tab[]).map(value => (
          <button key={value} type="button" aria-pressed={tab === value}
            data-selected={tab === value || undefined} onClick={() => selectTab(value)}>
            {value === 'all' ? 'All' : 'Unread'}
          </button>
        ))}
      </div>

      {message && <p className="auth-error" role="alert">{message}</p>}
      {error && (
        <p className="auth-error" role="alert">
          {error}{' '}
          <button type="button" className="auth-text-action"
            onClick={() => void loadFirst(tab, list.loaded ? 'merge' : 'replace')}>
            Retry
          </button>
        </p>
      )}

      {loading && !list.loaded ? (
        <SkeletonSection label="Loading notifications…" className="notification-skeleton">
          {[0, 1, 2, 3].map(key => (
            <div key={key} className="notification-skeleton-row">
              <SkeletonBar width="2.75rem" height="2.75rem" radius="50%" />
              <div>
                <SkeletonBar width="55%" height=".95rem" radius=".4rem" />
                <SkeletonBar width="80%" height=".75rem" style={{ marginTop: '.4rem' }} />
              </div>
            </div>
          ))}
        </SkeletonSection>
      ) : list.items.length === 0 ? (
        <div className="notification-empty">
          <span className="notification-icon" aria-hidden="true"><Bell size={22} /></span>
          <p><strong>{tab === 'unread' ? 'You’re all caught up.' : 'No notifications yet.'}</strong></p>
          {tab === 'all' && <p>Budget alerts, summaries and reminders will appear here.</p>}
        </div>
      ) : (
        <>
          {unreadVisible.length > 0 && (
            <div className="notification-list-actions">
              <button type="button" className="auth-text-action" disabled={markingVisible}
                onClick={() => void markVisibleAsRead()}>
                {markingVisible ? 'Marking…' : 'Mark visible as read'}
              </button>
            </div>
          )}
          <ul className="notification-list">
            {list.items.map(item => {
              const copy = notificationCopy(item)
              const Icon = familyIcons[notificationFamily(item.kind)]
              const time = notificationTime(item.createdAt)
              const unread = !item.readAt
              return (
                <li key={item.id}>
                  <button type="button" className="notification-row" data-unread={unread || undefined}
                    aria-label={`${copy.title}. ${copy.body}${unread ? ' Unread.' : ''}`}
                    onClick={() => openItem(item)}>
                    <span className="notification-icon" aria-hidden="true"><Icon size={20} /></span>
                    <span className="notification-row-copy">
                      <strong>{copy.title}</strong>
                      <span>{copy.body}</span>
                    </span>
                    <span className="notification-row-meta">
                      <time dateTime={item.createdAt} title={time.title}>{time.label}</time>
                      {unread
                        ? <span className="notification-unread-dot" aria-hidden="true" />
                        : <ChevronRight size={16} aria-hidden="true" />}
                    </span>
                  </button>
                </li>
              )
            })}
          </ul>
          {list.hasMore && (
            <button type="button" className="notification-load-more" disabled={loadingMore}
              onClick={() => void loadMore()}>
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          )}
        </>
      )}
    </section>
  )
}
