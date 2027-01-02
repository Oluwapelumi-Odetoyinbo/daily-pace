import {
  ArrowUpRight, Banknote, Bell, Camera, Eye, EyeOff, Car, Check, ChevronDown, ChevronRight,
  Clock, CreditCard, FileText, Fingerprint, House, KeyRound, LifeBuoy, LogOut, Mail, Moon,
  PieChart, Plus, ShieldCheck, Smartphone, Gift, Heart, ShoppingCart, Trash2, UserRound, Utensils, Wallet, Wifi, X,
  type LucideIcon,
} from 'lucide-react'
import { Fragment, lazy, Suspense, type FormEvent, type ReactNode, useCallback, useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router'
import './dashboard.css'
import { accountRequest, signOut as endSession, type AccountProfile } from './auth/session'
import { AccountSettings } from './auth/AccountSettings'
import { ProfileLayout, type ProfileSection } from './auth/ProfileLayout'
import { ExpenseWorkspace } from './expenses/ExpenseWorkspace'
import { DashboardSummary } from './DashboardSummary'
import { BudgetWorkspace } from './budgets/BudgetWorkspace'
import { DashboardMenu, type MenuSection } from './DashboardMenu'
import { ExpenseCategoryCard, QuickActionsCard, SpendingStreakCard } from './DashboardQuickCards'
import { SavingsWorkspace, type SavingsHeader } from './savings/SavingsWorkspace'
import { NotificationsWorkspace, type NotificationAction, type NotificationsHeader } from './notifications/NotificationsWorkspace'
import { readUnreadBadge, type UnreadBadge } from './notifications/notificationsApi'
import { markPushReregistrationPending, preparePush, reconcilePush } from './notifications/push'
import { RemindersWorkspace } from './reminders/RemindersWorkspace'
import type { AnalyticsDrillDown } from './analytics/AnalyticsWorkspace'

// Analytics carries Recharts (via the shadcn chart component), so it is
// code-split and only loaded once the user first opens Insights.
const AnalyticsWorkspace = lazy(() =>
  import('./analytics/AnalyticsWorkspace').then(module => ({ default: module.AnalyticsWorkspace })))

const categories = { Food: Utensils, Transport: Car, Gifts: Gift, Health: Heart, Groceries: ShoppingCart, 'Airtime & Data': Wifi, Other: CreditCard }
type Category = keyof typeof categories
const categoryColors: Record<Category, string> = { Food: '#299565', Transport: '#e99b45', Gifts: '#d8c2ea', Health: '#f1b1c0', Groceries: '#a9d7b9', 'Airtime & Data': '#8570cb', Other: '#4b96c0' }
type Expense = { id: string; name: string; category: Category; amount: number; minutes: number }
const lagosClock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' })
function dayMinutes(time: number) {
  const [hours, minutes] = lagosClock.format(time).split(':').map(Number)
  return hours * 60 + minutes
}
function expenseTime(minutes: number) {
  return `${Math.floor(minutes / 60) % 12 || 12}:${String(minutes % 60).padStart(2, '0')} ${minutes < 720 ? 'AM' : 'PM'}`
}
const demoStart = dayMinutes(Date.now())
const demoExpenses: Expense[] = [
  { id: 'lunch', name: 'Lunch', category: 'Food', amount: 150000, minutes: Math.max(0, demoStart - 45) },
  { id: 'transport', name: 'Transport', category: 'Transport', amount: 120000, minutes: Math.max(0, demoStart - 180) },
  { id: 'data', name: 'Mobile data', category: 'Airtime & Data', amount: 80000, minutes: Math.max(0, demoStart - 240) },
]
const account = { name: 'Ada Bello', displayName: 'Ada', email: 'ada@example.com', initials: 'AB' }
const initialDailyLimit = 1_000_000
const paceScore = 85
const appVersion = '0.1.0'
const currencies = {
  NGN: { label: 'Nigerian naira', symbol: '₦' },
  USD: { label: 'US dollar', symbol: '$' },
  GBP: { label: 'British pound', symbol: '£' },
  EUR: { label: 'Euro', symbol: '€' },
} as const
type CurrencyCode = keyof typeof currencies
const resetTimes = {
  '00:00': '12:00 AM',
  '06:00': '6:00 AM',
  '12:00': '12:00 PM',
} as const
type ResetTime = keyof typeof resetTimes
const money = (amount: number, code: CurrencyCode = 'NGN', digits = 2) =>
  `${currencies[code].symbol}${new Intl.NumberFormat('en-NG', { maximumFractionDigits: digits }).format(Math.abs(amount) / 100)}`
const today = new Date()
const todayShort = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }).format(today)
const todayLong = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(today)
const sections = [
  { label: 'Home', icon: House },
  { label: 'Expenses', icon: CreditCard },
  { label: 'Insights', icon: PieChart },
  { label: 'Profile', icon: UserRound },
] as const
const mobileTabs = [
  { label: 'Home', icon: House },
  { label: 'Expenses', icon: CreditCard },
  { label: 'Income', icon: Wallet },
] as const
type Section = typeof sections[number]['label'] | Exclude<MenuSection, 'Preferences' | 'Notifications' | 'Security'>
const dashboardViews: Section[] = [
  'Home', 'Expenses', 'Income', 'Transactions', 'Budgets', 'Allowance', 'Profile', 'Insights',
  'Reminders', 'Savings', 'Pace Score', 'Categories', 'Inbox',
]
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const profilePanels: ProfileSection[] = ['Account', 'Preferences', 'Notifications', 'Security']

function parseDashboardView(value: string | null): Section {
  if (value === 'Savings goals') return 'Savings'
  return value && dashboardViews.includes(value as Section) ? value as Section : 'Home'
}

function parseProfilePanel(value: string | null): ProfileSection {
  return value && profilePanels.includes(value as ProfileSection) ? value as ProfileSection : 'Account'
}

function dashboardSearch(section: Section, panel?: ProfileSection) {
  if (section === 'Home') return ''
  const params = new URLSearchParams({ view: section })
  if (section === 'Profile' && panel && panel !== 'Account') params.set('panel', panel)
  const query = params.toString()
  return query ? `?${query}` : ''
}
type Dialog = 'expense' | 'displayName' | 'email' | 'dailyLimit' | 'currency' | 'resetTime'
  | 'password' | 'devices' | 'logoutAll' | 'terms' | 'privacy' | 'delete'
const dialogTitles: Record<Dialog, string> = {
  expense: 'Add expense',
  displayName: 'Display name',
  email: 'Email address',
  dailyLimit: 'Daily limit',
  currency: 'Currency',
  resetTime: 'When the day resets',
  password: 'Change password',
  devices: 'Active devices',
  logoutAll: 'Log out of all devices?',
  terms: 'Terms',
  privacy: 'Privacy',
  delete: 'Delete account?',
}

const paceLabels = { steady: 'On pace', ahead: 'Slightly ahead', over: 'Over pace' }

export function DashboardPage({ profile }: { profile?: AccountProfile }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const section = parseDashboardView(searchParams.get('view'))
  const profileSection = section === 'Profile' ? parseProfilePanel(searchParams.get('panel')) : 'Account'
  const profileReturnRef = useRef<Section>('Home')
  const settingsReturnRef = useRef<Section>('Profile')
  const [expenses, setExpenses] = useState(demoExpenses)
  const [allowanceFrom, setAllowanceFrom] = useState<'Home' | 'Budgets'>('Home')
  const [liveExpenseRequest, setLiveExpenseRequest] = useState<{ categoryId?: string }>()
  const [expenseHistoryRequest, setExpenseHistoryRequest] = useState(0)
  const [transactionFilterRequest, setTransactionFilterRequest] = useState<((AnalyticsDrillDown | { incomeSourceId: string }) & { nonce: number }) | null>(null)
  const [homeSourceId, setHomeSourceId] = useState('')
  const [financeRevision, setFinanceRevision] = useState(0)
  // Keep Analytics mounted (state preserved) after its first visit, but
  // do not load its chunk before then.
  const [analyticsMounted, setAnalyticsMounted] = useState(false)
  useEffect(() => {
    if (section === 'Insights') setAnalyticsMounted(true)
  }, [section])
  const [liveIncomeRequest, setLiveIncomeRequest] = useState<{ categoryId?: string }>()
  const [savingsEntryRequest, setSavingsEntryRequest] = useState(0)
  const [savingsHeader, setSavingsHeader] = useState<SavingsHeader | null>(null)
  const [badge, setBadge] = useState<UnreadBadge>({ count: 0, capped: false })
  const [pushRevision, setPushRevision] = useState(0)
  const [inboxHeader, setInboxHeader] = useState<NotificationsHeader | null>(null)
  const [savingsPlanRequest, setSavingsPlanRequest] = useState<{ id: string; nonce: number } | null>(null)
  const [notificationResolveRequest, setNotificationResolveRequest] = useState<{ id: string; nonce: number } | null>(null)
  const [reminderOpenRequest, setReminderOpenRequest] = useState<{ id: string; nonce: number } | null>(null)
  // Deep-link targets arrive as query params (see main.tsx entry routes) and
  // are consumed once; ordinary navigation drops them from the URL.
  const [initialTarget] = useState(() => ({
    notification: searchParams.get('notification'),
    plan: searchParams.get('plan'),
    reminder: searchParams.get('reminder'),
  }))
  const [theme, setTheme] = useState<'light' | 'dark'>(() => document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light')
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [selectedCategory, setSelectedCategory] = useState<Category>()
  const [reveal, setReveal] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0)
  const [result, setResult] = useState('')
  const [affordability, setAffordability] = useState<{ text: string; over: boolean }>()
  const [displayName, setDisplayName] = useState(profile?.displayName ?? account.displayName)
  const [email, setEmail] = useState(profile?.email ?? account.email)
  const [photo, setPhoto] = useState<string>()
  const [dailyLimit, setDailyLimit] = useState(initialDailyLimit)
  const [currency, setCurrency] = useState<CurrencyCode>('NGN')
  const [resetTime, setResetTime] = useState<ResetTime>('00:00')
  const [reminders, setReminders] = useState(true)
  const [biometric, setBiometric] = useState(false)
  const [settingsMessage, setSettingsMessage] = useState('')
  const modal = useRef<HTMLDialogElement>(null)
  const main = useRef<HTMLElement>(null)
  const photoInput = useRef<HTMLInputElement>(null)
  const spent = expenses.reduce((sum, expense) => sum + expense.amount, 0)
  const remaining = dailyLimit - spent
  const dark = theme === 'dark'
  const formatMoney = (amount: number) => money(amount, currency)
  let cumulative = 0
  const breakdown = (Object.keys(categories) as Category[]).map(category => {
    const total = expenses.filter(expense => expense.category === category).reduce((sum, expense) => sum + expense.amount, 0)
    const start = cumulative
    cumulative += total
    return { category, total, segment: `${categoryColors[category]} ${100 * start / spent}% ${100 * cumulative / spent}%` }
  }).filter(item => item.total > 0)
  const [balanceVisible,setBalanceVisible] = useState(true)
  const [now,setNow] = useState(Date.now)
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 30000); return () => window.clearInterval(timer) }, [])
  const percent = spent / dailyLimit * 100


  const minutes = dayMinutes(now)
  const expected = minutes / 1440 * 100
  const pace = percent > 100 || percent - expected >= 18 ? 'over' : percent - expected >= 8 ? 'ahead' : 'steady'
  const greeting = minutes < 720 ? 'Good morning' : minutes < 1080 ? 'Good afternoon' : 'Good evening'
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const start = performance.now()
    let frame = 0
    function animate(time: number) {
      const progress = Math.min(1, (time - start) / 640)
      setReveal(1 - (1 - progress) ** 3)
      if (progress < 1) frame = requestAnimationFrame(animate)
    }
    frame = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(frame)
  }, [])

  useEffect(() => {
    if (dialog && !modal.current?.open) modal.current?.showModal()
  }, [dialog])

  function toggleTheme() {
    const next = dark ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    setTheme(next)
    try {
      localStorage.setItem('daily-pace-theme', next)
    } catch {
      // The theme still applies for this visit.
    }
  }

  function goDashboard(next: Section, panel?: ProfileSection, replace = false) {
    const search = dashboardSearch(next, panel ?? (next === 'Profile' ? 'Account' : undefined))
    if (!replace && search === location.search && next === section
      && (next !== 'Profile' || (panel ?? 'Account') === profileSection)) return
    navigate({ pathname: location.pathname, search }, { replace })
    main.current?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }

  function selectSection(next: Section) {
    goDashboard(next)
  }

  function openSavings() {
    setSavingsEntryRequest(value => value + 1)
    selectSection('Savings')
  }

  function signOut(everywhere = false) {
    modal.current?.close()
    if (!profile) {
      // Demo dashboard: no server session to end.
      navigate('/login', { state: { email, signedOutEverywhere: everywhere } })
      return
    }
    void (async () => {
      // Log out everywhere first while the cookie session still works,
      // then end this browser's session (hooks disable push, then
      // DELETE /api/web-session clears the cookie).
      if (everywhere) await accountRequest<void>('/api/auth/logout-all', { method: 'POST' }).catch(() => {})
      const confirmed = await endSession()
      navigate('/login', { replace: true, state: { email, signedOutEverywhere: everywhere, localSignOut: !confirmed } })
    })()
  }

  function requestLiveExpense(categoryId?: string) {
    setLiveExpenseRequest({ categoryId })
  }

  function requestLiveIncome() {
    if (profile) setLiveIncomeRequest({})
    else selectSection('Income')
  }

  function refreshFinance() {
    setFinanceRevision(value => value + 1)
  }

  // Unread badge: coalesced refreshes, last good count kept on failure,
  // exponential backoff for the background tick. Never blocks mutations.
  const badgeInFlight = useRef(false)
  const badgeQueued = useRef(false)
  const badgeFailures = useRef(0)
  const badgeNextRetryAt = useRef(0)
  const refreshBadge = useCallback(() => {
    if (!profile) return
    if (badgeInFlight.current) {
      badgeQueued.current = true
      return
    }
    badgeInFlight.current = true
    readUnreadBadge()
      .then(next => {
        badgeFailures.current = 0
        badgeNextRetryAt.current = 0
        setBadge(next)
      })
      .catch(() => {
        badgeFailures.current += 1
        badgeNextRetryAt.current = Date.now()
          + Math.min(300_000, 60_000 * 2 ** (badgeFailures.current - 1))
      })
      .finally(() => {
        badgeInFlight.current = false
        if (badgeQueued.current) {
          badgeQueued.current = false
          refreshBadge()
        }
      })
  }, [profile])

  useEffect(() => { refreshBadge() }, [refreshBadge])

  const badgeFinanceRevision = useRef(financeRevision)
  useEffect(() => {
    if (financeRevision === badgeFinanceRevision.current) return
    badgeFinanceRevision.current = financeRevision
    refreshBadge()
  }, [financeRevision, refreshBadge])

  useEffect(() => {
    if (!profile) return
    const refresh = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return
      if (Date.now() < badgeNextRetryAt.current) return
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
  }, [profile, refreshBadge])

  // Web Push (Phase 4): prepare the service worker + VAPID key and
  // reconcile this device's subscription after login; never prompts.
  useEffect(() => {
    if (profile) preparePush(profile.id)
  }, [profile])

  // Service worker messages: a push arrived (refresh badge + inbox) or a
  // notification was tapped (also navigate to its deep link). Displaying a
  // push never marks it read; the inbox resolution does that only after
  // confirming the notification belongs to this account.
  useEffect(() => {
    if (!profile || !('serviceWorker' in navigator)) return
    const accountId = profile.id
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: unknown; deepLink?: unknown } | null
      if (!data || typeof data.type !== 'string') return
      if (data.type === 'push-subscription-changed') {
        // The browser replaced the endpoint; re-register under this
        // account (reconcile deletes the old device row first).
        markPushReregistrationPending()
        void reconcilePush(accountId).catch(() => {})
        return
      }
      if (data.type !== 'inbox-refresh') return
      refreshBadge()
      setPushRevision(value => value + 1)
      if (typeof data.deepLink !== 'string') return
      const match = /^\/(notifications|reminders|savings\/plans)\/([0-9a-f-]{36})$/i.exec(data.deepLink)
      const plain = data.deepLink === '/notifications'
      if (plain) {
        selectSection('Inbox')
      } else if (match && uuidPattern.test(match[2])) {
        const nonce = Date.now()
        if (match[1] === 'notifications') {
          setNotificationResolveRequest({ id: match[2], nonce })
          selectSection('Inbox')
        } else if (match[1] === 'reminders') {
          setReminderOpenRequest({ id: match[2], nonce })
          selectSection('Reminders')
        } else if (match[1] === 'savings/plans') {
          setSavingsPlanRequest({ id: match[2], nonce })
          selectSection('Savings')
        }
      }
    }
    navigator.serviceWorker.addEventListener('message', onMessage)
    return () => navigator.serviceWorker.removeEventListener('message', onMessage)
    // selectSection is stable enough for this listener's lifetime.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, refreshBadge])

  useEffect(() => {
    if (!profile) return
    if (initialTarget.notification && uuidPattern.test(initialTarget.notification)) {
      setNotificationResolveRequest({ id: initialTarget.notification, nonce: 1 })
    }
    if (initialTarget.plan && uuidPattern.test(initialTarget.plan)) {
      setSavingsPlanRequest({ id: initialTarget.plan, nonce: 1 })
    }
    if (initialTarget.reminder && uuidPattern.test(initialTarget.reminder)) {
      setReminderOpenRequest({ id: initialTarget.reminder, nonce: 1 })
    }
    // Consume the deep-link target once on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile])

  function openSavingsPlan(planId: string) {
    setSavingsPlanRequest({ id: planId, nonce: Date.now() })
    selectSection('Savings')
  }

  function openReminders(reminderId?: string) {
    if (reminderId && uuidPattern.test(reminderId)) {
      setReminderOpenRequest({ id: reminderId, nonce: Date.now() })
    }
    selectSection('Reminders')
  }

  function editAllowance(from: 'Home' | 'Budgets') {
    setAllowanceFrom(from)
    selectSection('Allowance')
  }

  function notificationAction(action: NotificationAction) {
    switch (action) {
      case 'add-income': requestLiveIncome(); break
      case 'add-expense': requestLiveExpense(); break
      case 'home': selectSection('Home'); break
      case 'allowance': editAllowance('Home'); break
      case 'budgets': selectSection('Budgets'); break
      case 'transactions': selectSection('Transactions'); break
      case 'reminders': openReminders(); break
    }
  }

  function openAccount(next: ProfileSection) {
    if (next === 'Account' && section !== 'Profile') profileReturnRef.current = section
    if (next !== 'Account') settingsReturnRef.current = section
    goDashboard('Profile', next)
  }

  function backFromScreen() {
    if (section === 'Profile' && profileSection !== 'Account') {
      goDashboard('Profile', 'Account')
      return
    }
    selectSection(backDestination)
  }

  function openDialog(next: Dialog, category?: Category) {
    if (profile && next === 'expense') {
      requestLiveExpense()
      return
    }
    setDialog(next)
    setSelectedCategory(category)
    setResult('')
    setSettingsMessage('')
  }

  function updateDisplayName(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('displayName') ?? '').trim()
    if (!name) {
      setSettingsMessage('Enter a display name.')
      return
    }
    setDisplayName(name)
    modal.current?.close()
  }

  function updateEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = String(new FormData(event.currentTarget).get('email') ?? '').trim()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(next)) {
      setSettingsMessage('Enter a valid email address.')
      return
    }
    setEmail(next)
    modal.current?.close()
  }

  function updateDailyLimit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amount = Math.round(Number(new FormData(event.currentTarget).get('limit')) * 100)
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      setSettingsMessage('Enter a daily limit above zero.')
      return
    }
    setDailyLimit(amount)
    modal.current?.close()
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSettingsMessage('Password changes are not connected in this preview.')
  }

  function deleteAccount() {
    modal.current?.close()
    navigate('/')
  }

  function saveAmount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const amount = Math.round(Number(data.get('amount')) * 100)
    if (!Number.isSafeInteger(amount) || amount <= 0) return

    const name = String(data.get('name') ?? '').trim()
    const category = String(data.get('category') ?? '')
    if (!name || !Object.hasOwn(categories, category)) {
      setResult('Enter an expense name and choose a category.')
      return
    }
    const expense = { id: crypto.randomUUID(), name, category: category as Category, amount, minutes: dayMinutes(Date.now()) }
    setExpenses(current => [expense, ...current])
    setAffordability(undefined)
    if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) navigator.vibrate?.(16)
    modal.current?.close()
  }

  function checkAmount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const amount = Math.round(Number(new FormData(event.currentTarget).get('amount')) * 100)
    if (!Number.isSafeInteger(amount) || amount <= 0) return
    setAffordability(amount <= remaining
      ? { text: `Fits today’s limit. You’d have ${formatMoney(remaining - amount)} left.`, over: false }
      : { text: `That’s ${formatMoney(amount - remaining)} over today’s limit.`, over: true })
  }

  const accountTitle = profileSection === 'Account' ? 'My Profile'
    : profileSection === 'Notifications' ? 'Notification Settings' : profileSection
  const backDestination = section === 'Profile' ? profileSection === 'Account' ? profileReturnRef.current : settingsReturnRef.current
    : section === 'Allowance' ? allowanceFrom : 'Home'
  const homeName = profile ? profile.nickname?.trim() || profile.displayName : displayName
  // Signed-in Savings screens drive the shell header themselves (title +
  // one-step-up back); demo/no-profile Savings keeps the default header.
  const savingsShellHeader = section === 'Savings' && profile ? savingsHeader : null
  const inboxShellHeader = section === 'Inbox' && profile ? inboxHeader : null
  const heading = savingsShellHeader ? savingsShellHeader.title
    : inboxShellHeader ? inboxShellHeader.title
    : section === 'Home' ? `${greeting}, ${homeName}.`
    : section === 'Profile' ? profile ? accountTitle : 'Profile'
      : section === 'Allowance' ? 'Daily allowance'
        : section === 'Inbox' ? 'Notifications'
        : section === 'Categories' ? 'Financial categories' : section === 'Insights' ? 'Analytics' : section
  const badgeLabel = badge.capped || badge.count >= 100 ? '99+' : String(badge.count)
  const bell = profile ? (
    <button type="button" className="dash-bell"
      aria-label={badge.count === 0
        ? 'Notifications'
        : `Notifications, ${badge.capped || badge.count >= 100 ? '99 or more' : badge.count} unread`}
      aria-current={section === 'Inbox' ? 'page' : undefined}
      onClick={() => { refreshBadge(); selectSection('Inbox') }}>
      <Bell size={20} aria-hidden="true" />
      {badge.count > 0 && <span className="dash-bell-badge" aria-hidden="true">{badgeLabel}</span>}
    </button>
  ) : undefined
  const addMenu = <DashboardMenu add onSelect={next => {
    if (next === 'Expenses') openDialog('expense')
    else if (next === 'Income') requestLiveIncome()
    else if (next === 'Savings') openSavings()
  }} />

  return (
    <div className="pace-dashboard" data-home={section === 'Home' || undefined}
      data-secondary-screen={Boolean(profile && section !== 'Home') || undefined}
      data-savings-screen={section === 'Savings' || undefined}>
      <nav className="dash-nav" data-desktop-only={Boolean(profile) || undefined} aria-label="Dashboard">
        {sections.map(({ label, icon: Icon }, index) => (
          <Fragment key={label}>
            {index === 2 && addMenu}
            <button type="button" aria-current={section === label ? 'page' : undefined}
              onClick={() => label === 'Profile' && profile ? openAccount('Account') : selectSection(label)}>
              <Icon size={20} aria-hidden="true" /> <span>{label}</span>
            </button>
          </Fragment>
        ))}
      </nav>
      {profile && section !== 'Savings' && <nav className="dash-nav dash-mobile-nav" aria-label="Dashboard">
        {mobileTabs.map(({ label, icon: Icon }) => (
          <button key={label} type="button" aria-current={section === label ? 'page' : undefined} onClick={() => selectSection(label)}>
            <Icon size={20} aria-hidden="true" /><span>{label}</span>
          </button>
        ))}
        <button type="button" aria-current={section === 'Profile' ? 'page' : undefined} onClick={() => openAccount('Account')}>
          <UserRound size={20} aria-hidden="true" /><span>Profile</span>
        </button>
      </nav>}
      <main className="dash-main" tabIndex={-1} ref={main}>
        <DashboardMenu title={heading} homeHeader={section === 'Home'} bell={bell}
          onBack={savingsShellHeader?.onBack ?? inboxShellHeader?.onBack
            ?? (section === 'Savings' || (profile && section !== 'Home') ? backFromScreen : undefined)}
          backLabel={savingsShellHeader
            ? savingsShellHeader.backLabel
            : inboxShellHeader
              ? inboxShellHeader.backLabel
              : `Back to ${backDestination === 'Profile' ? 'My Profile' : backDestination}`}
          active={section === 'Profile' && profileSection !== 'Account' ? profileSection : section} onSelect={next => {
          if (next === 'Categories' && profile) navigate('/categories')
          else if (next === 'Profile' || next === 'Preferences' || next === 'Notifications' || next === 'Security') openAccount(next === 'Profile' ? 'Account' : next)
          else if (next === 'Savings') openSavings()
          else if (next === 'Allowance') editAllowance(section === 'Budgets' ? 'Budgets' : 'Home')
          else selectSection(next)
        }} />
        {section === 'Home' && profile && <DashboardSummary financeRevision={financeRevision}
          onAddExpense={requestLiveExpense}
          onViewExpenses={() => { setExpenseHistoryRequest(value => value + 1); selectSection('Expenses') }}
          onAddIncome={requestLiveIncome}
          onOpenIncome={() => selectSection('Income')}
          onCreateBudget={() => selectSection('Budgets')}
          onOpenBudgets={() => selectSection('Budgets')}
          onCreateSavingsPlan={openSavings}
          sourceId={homeSourceId} onSourceChange={setHomeSourceId} />}
        {section === 'Home' && !profile && (
          <>
            <section className="dash-hero" aria-labelledby="allowance-title">
              <div className="dash-hero-inner">
              <div className="dash-allowance-top">
                  <div><h2 id="allowance-title">{remaining < 0 ? "Over your daily limit" : "Available to spend today"}</h2><p className="dash-balance" aria-hidden="true">{balanceVisible ? formatMoney(reveal < 1 ? Math.round(remaining * reveal / 100) * 100 : remaining) : '••••••'}</p>
                  <p className="sr-only">{balanceVisible ? formatMoney(remaining) : 'Amount hidden'}</p>
                </div><button className="dash-icon dash-visibility" type="button" aria-label={balanceVisible ? "Hide balance" : "Show balance"} onClick={() => setBalanceVisible(!balanceVisible)}>{balanceVisible ? <Eye size={19}/> : <EyeOff size={19}/>}</button></div>
              {balanceVisible && (<div className="dash-budget" data-pace={pace}>
                  <div className="dash-budget-label"><span>{formatMoney(spent)} of {formatMoney(dailyLimit)} spent</span><span className="dash-pace-chip">{pace === 'steady' && <Check size={14} aria-hidden="true" />}{paceLabels[pace]}</span></div>
                  <div className="dash-pace-track" role="img" aria-label={`Spending is ${Math.round(percent)} percent of the daily limit. Pace target for this time is ${Math.round(expected)} percent.`}>
                    <span className="dash-pace-fill" style={{ width: `${Math.min(100, percent) * reveal}%` }} />
                    <span className="dash-pace-marker" style={{ left: `${expected}%` }} />
                  </div>
                  <p className="dash-marker-key"><span aria-hidden="true" /> Pace target for this time of day</p>
                </div>
              )}
              <form className="dash-afford" onSubmit={checkAmount}>
                <label htmlFor="afford-amount">Can I afford this?</label>
                <div className="dash-afford-control">
                  <span aria-hidden="true">₦</span>
                  <input id="afford-amount" name="amount" type="number" inputMode="decimal" min="0.01" max="1000000000" step="0.01" required placeholder="Enter amount" onChange={() => setAffordability(undefined)} />
                  <button className="welcome-action welcome-action-primary" type="submit">Check<span className="sr-only"> amount</span></button>
                </div>
                {affordability && <p className="dash-afford-result" data-over={affordability.over || undefined} role="status">{affordability.text}</p>}
              </form>
              </div>
            </section>
            <div className="dash-home-body">
            <dl className="dash-home-metrics">
              <div><dt>Pace Score</dt><dd>{paceScore}/100</dd></div>
            </dl>
            <QuickActionsCard onAddExpense={() => openDialog('expense')} onAddIncome={requestLiveIncome}
              onCreateSavingsPlan={openSavings} />
            <SpendingStreakCard sample />
            <ExpenseCategoryCard actions={{
              Food: () => openDialog('expense', 'Food'),
              Transport: () => openDialog('expense', 'Transport'),
              Gifts: () => openDialog('expense', 'Gifts'),
              Health: () => openDialog('expense', 'Health'),
              Groceries: () => openDialog('expense', 'Groceries'),
            }} />
            <section className="dash-expenses"><div className="dash-section-heading">
                <h2 id="recent-title">Recent expenses</h2><button type="button" className="dash-link" onClick={() => selectSection("Expenses")}>View all</button>
              </div>
              <p className="dash-expense-date">Today</p>
              <ExpenseList expenses={expenses.slice(0, 4)} money={formatMoney} />
            </section>
            <p className="dash-demo">Sample spending data · Changes apply to this visit only</p>
            </div>
          </>
        )}

        {profile && <ExpenseWorkspace visible={section === 'Expenses'} editorRequest={liveExpenseRequest}
          historyRequest={expenseHistoryRequest}
          onRecordChange={refreshFinance} onViewLinkedExpenses={incomeId => { setTransactionFilterRequest({ incomeSourceId: incomeId, nonce: Date.now() }); selectSection('Transactions') }}
          clearEditorRequest={() => setLiveExpenseRequest(undefined)} />}
        {profile && <ExpenseWorkspace visible={section === 'Transactions'} transactions financeRevision={financeRevision} onRecordChange={refreshFinance} filterRequest={transactionFilterRequest} onViewLinkedExpenses={incomeId => { setTransactionFilterRequest({ incomeSourceId: incomeId, nonce: Date.now() }); selectSection('Transactions') }} />}
        {section === 'Transactions' && !profile && <section className="dash-expenses">
          <p className="text-muted">Sign in to see your transaction history.</p>
          <button className="auth-text-action" type="button" onClick={() => navigate('/login')}>Log in</button>
        </section>}
        {section === 'Expenses' && !profile && (
          <section className="dash-expenses">
            <div className="dash-section-heading"><h2>Today’s expenses</h2><button className="dash-link" type="button" onClick={() => openDialog('expense')}>Add expense</button></div>
            <ExpenseList expenses={expenses} money={formatMoney} />
          </section>
        )}
        {profile && (section === 'Insights' || analyticsMounted) && (
          <Suspense fallback={section === 'Insights'
            ? <section className="dash-expenses"><p className="text-muted" role="status">Loading Analytics…</p></section>
            : null}>
            <AnalyticsWorkspace visible={section === 'Insights'} financeRevision={financeRevision}
              onDrillDown={request => { setTransactionFilterRequest({ ...request, nonce: Date.now() }); selectSection('Transactions') }} />
          </Suspense>
        )}
        {profile && <ExpenseWorkspace kind="income" visible={section === 'Income'} editorRequest={liveIncomeRequest} financeRevision={financeRevision} onRecordChange={refreshFinance} onViewLinkedExpenses={incomeId => { setTransactionFilterRequest({ incomeSourceId: incomeId, nonce: Date.now() }); selectSection('Transactions') }}
          clearEditorRequest={() => setLiveIncomeRequest(undefined)} />}
        {section === 'Income' && !profile && <section className="dash-expenses">
          <p className="text-muted">Sign in to record and view income.</p>
          <button className="auth-text-action" type="button" onClick={() => navigate('/login')}>Log in</button>
        </section>}
        {profile && <BudgetWorkspace visible={section === 'Budgets'} allowanceVisible={section === 'Allowance'}
          onEditAllowance={() => editAllowance('Budgets')} onOpenBudgets={() => selectSection('Budgets')}
          onOpenIncome={() => selectSection('Income')}
          financeRevision={financeRevision} onPlanChange={refreshFinance} />}
        {(section === 'Budgets' || section === 'Allowance') && !profile && <section className="dash-expenses">
          <p className="text-muted">Sign in to create and manage budgets.</p>
          <button className="auth-text-action" type="button" onClick={() => navigate('/login')}>Log in</button>
        </section>}
        {profile && <RemindersWorkspace visible={section === 'Reminders'}
          refreshBadge={refreshBadge} openRequest={reminderOpenRequest} />}
        {section === 'Reminders' && !profile && <section className="dash-expenses">
          <p className="text-muted">Sign in to create and manage reminders.</p>
          <button className="auth-text-action" type="button" onClick={() => navigate('/login')}>Log in</button>
        </section>}
        {profile && <NotificationsWorkspace visible={section === 'Inbox'}
          financeRevision={financeRevision} pushRevision={pushRevision} refreshBadge={refreshBadge}
          onOpenSavingsPlan={openSavingsPlan}
          onOpenReminders={openReminders}
          onAction={notificationAction}
          resolveRequest={notificationResolveRequest}
          onHeaderChange={setInboxHeader} />}
        {section === 'Inbox' && !profile && <section className="dash-expenses">
          <p className="text-muted">Sign in to see your notifications.</p>
          <button className="auth-text-action" type="button" onClick={() => navigate('/login')}>Log in</button>
        </section>}
        {profile && <SavingsWorkspace visible={section === 'Savings'} entryRequest={savingsEntryRequest} planRequest={savingsPlanRequest} onHeaderChange={setSavingsHeader} />}
        {section === 'Savings' && !profile && <section className="dash-expenses">
          <p className="text-muted">Sign in to create and track savings plans.</p>
          <button className="auth-text-action" type="button" onClick={() => navigate('/login')}>Log in</button>
        </section>}
        {section === 'Pace Score' && <section className="dash-expenses"><p className="text-muted">Pace Score is coming soon.</p></section>}
        {section === 'Categories' && <section className="dash-expenses">
          <p className="text-muted">Sign in to manage your financial categories.</p>
          <button className="auth-text-action" type="button" onClick={() => navigate('/login')}>Log in</button>
        </section>}
        {section === 'Insights' && !profile && (
          <section className="dash-expenses">
            <h2>Spending by category</h2>
            <div className="dash-report">
            <div className="dash-ring" style={{ background: spent ? `conic-gradient(${breakdown.map(item => item.segment).join(', ')})` : undefined }}>
              <div><span>Spent today</span><strong>{formatMoney(spent)}</strong></div>
            </div>
            <dl className="dash-insights">
              {breakdown.map(({ category, total }) => <div key={category}><dt><i style={{ background: categoryColors[category] }} />{category}</dt><dd>{formatMoney(total)}</dd></div>)}
            </dl>
            </div>
          </section>
        )}
        {profile && <AccountSettings profile={profile} visible={section === 'Profile'} active={profileSection}
          onSelect={openAccount} onRegionChange={refreshFinance} />}
        {section === 'Profile' && !profile && (
          <ProfileLayout
            active={profileSection === 'Notifications' ? 'Preferences' : profileSection}
            onSelect={openAccount}
            identity={<>
              <div className="profile-photo">
                {photo
                  ? <img src={photo} alt={`${account.name} profile`} />
                  : <span aria-hidden="true">{account.initials}</span>}
                <button
                  className="profile-photo-edit"
                  type="button"
                  onClick={() => photoInput.current?.click()}
                  aria-label="Change profile photo"
                >
                  <Camera size={15} aria-hidden="true" />
                </button>
                <input
                  ref={photoInput}
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  aria-label="Upload profile photo"
                  onChange={event => {
                    const file = event.currentTarget.files?.[0]
                    if (file) setPhoto(URL.createObjectURL(file))
                    event.currentTarget.value = ''
                  }}
                />
              </div>
              <div className="profile-summary-copy"><strong>{account.name}</strong><p>{email}</p></div>
            </>}
            panels={{
              Account: <>
                <section className="settings-section" aria-labelledby="account-title">
                  <h3 id="account-title">Personal information</h3>
                  <div className="settings-group">
                    <SettingsRow icon={UserRound} label="Display name" value={displayName} onClick={() => openDialog('displayName')} />
                    <SettingsRow icon={Mail} label="Email" value={email} onClick={() => openDialog('email')} />
                  </div>
                </section>
                <section className="settings-section" aria-labelledby="about-title">
                  <h3 id="about-title">About</h3>
                  <div className="settings-group">
                    <a className="settings-row" href="mailto:hello@dailypace.app">
                      <LifeBuoy className="settings-icon" size={18} aria-hidden="true" />
                      <span className="settings-key">Help and feedback</span>
                      <ChevronRight className="settings-chevron" size={17} aria-hidden="true" />
                    </a>
                    <SettingsRow icon={FileText} label="Terms" onClick={() => openDialog('terms')} />
                    <SettingsRow icon={ShieldCheck} label="Privacy" onClick={() => openDialog('privacy')} />
                  </div>
                </section>
              </>,
              Preferences: <>
                <section className="settings-section" aria-labelledby="preferences-title">
                  <h3 id="preferences-title">Appearance and reminders</h3>
                  <div className="settings-group">
                    <SettingsRow icon={Moon} label="Dark mode" switchState={dark} onClick={toggleTheme} />
                    <SettingsRow icon={Bell} label="Daily reminders" switchState={reminders} onClick={() => setReminders(current => !current)} />
                  </div>
                </section>
                <section className="settings-section" aria-labelledby="budget-title">
                  <h3 id="budget-title">Budget</h3>
                  <div className="settings-group">
                    <SettingsRow icon={Wallet} label="Daily limit" value={formatMoney(dailyLimit)} onClick={() => openDialog('dailyLimit')} />
                    <SettingsRow icon={Banknote} label="Currency" value={`${currency} (${currencies[currency].symbol})`} onClick={() => openDialog('currency')} />
                    <SettingsRow icon={Clock} label="Day resets" value={resetTimes[resetTime]} onClick={() => openDialog('resetTime')} />
                  </div>
                </section>
              </>,
              Security: <>
                <section className="settings-section" aria-labelledby="security-title">
                  <h3 id="security-title">Sign-in settings</h3>
                  <div className="settings-group">
                    <SettingsRow icon={KeyRound} label="Change password" onClick={() => openDialog('password')} />
                    <SettingsRow icon={Fingerprint} label="Biometric lock" switchState={biometric} onClick={() => setBiometric(current => !current)} />
                    <SettingsRow icon={Smartphone} label="Active devices" value="2 devices" onClick={() => openDialog('devices')} />
                    <SettingsRow icon={LogOut} label="Log out of all devices" onClick={() => openDialog('logoutAll')} />
                  </div>
                </section>
                <div className="profile-footer">
                  <button className="profile-logout" type="button" onClick={() => signOut()}>
                    <LogOut size={17} aria-hidden="true" />Log out
                  </button>
                  <button className="profile-delete" type="button" onClick={() => openDialog('delete')}>
                    <Trash2 size={17} aria-hidden="true" />Delete account
                  </button>
                  <p className="profile-version">Daily Pace v{appVersion}</p>
                </div>
              </>,
            }}
          />
        )}
        {!profile && section !== 'Home' && section !== 'Profile' && section !== 'Savings' && section !== 'Inbox' && <p className="dash-demo">Demo dashboard · Sample data for this visit</p>}
      </main>
      <dialog ref={modal} className="dash-dialog" aria-labelledby="dash-dialog-title" onClose={() => setDialog(null)}>
        <div className="dash-section-heading">
          <h2 id="dash-dialog-title">{dialog ? dialogTitles[dialog] : 'Add expense'}</h2>
          <button className="dash-icon" type="button" onClick={() => modal.current?.close()} aria-label="Close"><X size={20} /></button>
        </div>
        {dialog === 'expense' && (
          <form key={dialog} className="dash-dialog-form" onSubmit={saveAmount}>
            <label>Expense name<input name="name" defaultValue={selectedCategory ?? ''} required maxLength={72} /></label>
            <label>Category<select name="category" defaultValue={selectedCategory}>{Object.keys(categories).map(category => <option key={category}>{category}</option>)}</select></label>
            <label>Amount ({currencies[currency].symbol})<input name="amount" type="number" inputMode="decimal" min="0.01" max="1000000000" step="0.01" required /></label>
            <button className="welcome-action welcome-action-primary" type="submit">Save expense</button>
            {result && <p className="dash-result" role="status">{result}</p>}
          </form>
        )}
        {dialog === 'displayName' && (
          <form key={dialog} className="dash-dialog-form" onSubmit={updateDisplayName}>
            <label>Display name<input name="displayName" type="text" autoComplete="nickname" defaultValue={displayName} maxLength={30} required /></label>
            <p className="settings-dialog-note">This is the name shown across Daily Pace.</p>
            {settingsMessage && <p className="dash-result" role="status">{settingsMessage}</p>}
            <button className="welcome-action welcome-action-primary" type="submit">Save display name</button>
          </form>
        )}
        {dialog === 'email' && (
          <form key={dialog} className="dash-dialog-form" onSubmit={updateEmail}>
            <label>Email address<input name="email" type="email" autoComplete="email" inputMode="email" defaultValue={email} required /></label>
            {settingsMessage && <p className="dash-result" role="status">{settingsMessage}</p>}
            <button className="welcome-action welcome-action-primary" type="submit">Save email</button>
          </form>
        )}
        {dialog === 'dailyLimit' && (
          <form key={dialog} className="dash-dialog-form" onSubmit={updateDailyLimit}>
            <label>Amount per day ({currencies[currency].symbol})<input name="limit" type="number" inputMode="decimal" min="1" step="0.01" defaultValue={dailyLimit / 100} required /></label>
            <p className="settings-dialog-note">Your limit refreshes at {resetTimes[resetTime]}. Spent today and the daily pace update everywhere.</p>
            {settingsMessage && <p className="dash-result" role="status">{settingsMessage}</p>}
            <button className="welcome-action welcome-action-primary" type="submit">Save daily limit</button>
          </form>
        )}
        {dialog === 'currency' && (
          <div className="settings-dialog">
            <div className="settings-choices" role="radiogroup" aria-label="Currency">
              {(Object.keys(currencies) as CurrencyCode[]).map(code => (
                <button
                  key={code}
                  className="settings-choice"
                  type="button"
                  role="radio"
                  aria-checked={currency === code}
                  data-selected={currency === code || undefined}
                  onClick={() => { setCurrency(code); modal.current?.close() }}
                >
                  <span className="settings-choice-symbol" aria-hidden="true">{currencies[code].symbol}</span>
                  <span className="settings-choice-label"><strong>{code}</strong><small>{currencies[code].label}</small></span>
                  {currency === code && <Check size={18} aria-hidden="true" />}
                </button>
              ))}
            </div>
            <p className="settings-dialog-note">Display currency only. Amounts in this demo are not converted.</p>
          </div>
        )}
        {dialog === 'resetTime' && (
          <div className="settings-dialog">
            <div className="settings-choices" role="radiogroup" aria-label="Daily reset time">
              {(Object.keys(resetTimes) as ResetTime[]).map(time => (
                <button
                  key={time}
                  className="settings-choice"
                  type="button"
                  role="radio"
                  aria-checked={resetTime === time}
                  data-selected={resetTime === time || undefined}
                  onClick={() => { setResetTime(time); modal.current?.close() }}
                >
                  <span className="settings-choice-label"><strong>{resetTimes[time]}</strong><small>Africa/Lagos · Fresh daily limit</small></span>
                  {resetTime === time && <Check size={18} aria-hidden="true" />}
                </button>
              ))}
            </div>
          </div>
        )}
        {dialog === 'password' && (
          <form key={dialog} className="dash-dialog-form" onSubmit={changePassword}>
            <label>Current password<input name="current" type="password" autoComplete="current-password" required /></label>
            <label>New password<input name="next" type="password" autoComplete="new-password" minLength={8} required /></label>
            <button className="welcome-action welcome-action-primary" type="submit">Update password</button>
            {settingsMessage && <p className="dash-result" role="status">{settingsMessage}</p>}
          </form>
        )}
        {dialog === 'devices' && (
          <div className="settings-dialog">
            <ul className="device-list">
              <li className="device-item">
                <span className="device-icon" aria-hidden="true"><Smartphone size={18} /></span>
                <span className="device-copy"><strong>This device</strong><small>Lagos, Nigeria · Active now</small></span>
                <span className="device-badge">Current</span>
              </li>
              <li className="device-item">
                <span className="device-icon" aria-hidden="true"><Smartphone size={18} /></span>
                <span className="device-copy"><strong>Chrome on Windows</strong><small>Lagos, Nigeria · 2 days ago</small></span>
              </li>
            </ul>
            <div className="profile-dialog-actions">
              <button className="welcome-action welcome-action-secondary" type="button" onClick={() => modal.current?.close()}>Done</button>
            </div>
          </div>
        )}
        {dialog === 'logoutAll' && (
          <div className="profile-dialog">
            <p className="profile-dialog-copy">You’ll be signed out everywhere you’re using Daily Pace and will need your password to get back in.</p>
            <div className="profile-dialog-actions">
              <button className="welcome-action welcome-action-secondary" type="button" onClick={() => modal.current?.close()}>Cancel</button>
              <button className="welcome-action welcome-action-primary" type="button" onClick={() => signOut(true)}>Log out everywhere</button>
            </div>
          </div>
        )}
        {dialog === 'terms' && (
          <div className="profile-dialog">
            <p className="settings-dialog-copy">Daily Pace is a demo budgeting experience. The account, expenses and progress in this preview are sample data, and nothing here is financial advice.</p>
            <div className="profile-dialog-actions">
              <button className="welcome-action welcome-action-secondary" type="button" onClick={() => modal.current?.close()}>Close</button>
            </div>
          </div>
        )}
        {dialog === 'privacy' && (
          <div className="profile-dialog">
            <p className="settings-dialog-copy">Your settings stay in this browser tab while you use the demo. Your theme choice is saved locally on this device, and no account details are sent to a server.</p>
            <div className="profile-dialog-actions">
              <button className="welcome-action welcome-action-secondary" type="button" onClick={() => modal.current?.close()}>Close</button>
            </div>
          </div>
        )}
        {dialog === 'delete' && (
          <div className="profile-dialog">
            <p className="profile-dialog-copy">This removes {account.name}, the sample expenses and every setting from this demo. This can’t be undone.</p>
            <div className="profile-dialog-actions">
              <button className="welcome-action welcome-action-secondary" type="button" onClick={() => modal.current?.close()}>Keep account</button>
              <button className="profile-danger-button" type="button" onClick={deleteAccount}>Delete account</button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  )
}

function ExpenseList({ expenses, compact, money }: { expenses: Expense[]; compact?: boolean; money: (amount: number) => string }) {
  return (
    <ul className="dash-expense-list">
      {expenses.map(({ id, name, category, amount, minutes }) => {
        const Icon = categories[category]
        return <li key={id}><span className="dash-expense-icon" data-category={category}><Icon size={19} aria-hidden="true" /></span><span className="dash-expense-label"><strong>{name}</strong><span>{category}{!compact && ` · ${expenseTime(minutes)}`}</span></span><strong className="dash-expense-amount">{money(amount)}</strong></li>
      })}
    </ul>
  )
}

function SettingsRow({ icon: Icon, label, value, switchState, onClick }: {
  icon: LucideIcon
  label: string
  value?: ReactNode
  switchState?: boolean
  onClick: () => void
}) {
  return (
    <button
      className="settings-row"
      type="button"
      role={switchState === undefined ? undefined : 'switch'}
      aria-checked={switchState}
      onClick={onClick}
    >
      <Icon className="settings-icon" size={18} aria-hidden="true" />
      <span className="settings-key">{label}</span>
      {value !== undefined && <span className="settings-value">{value}</span>}
      {switchState === undefined
        ? <ChevronRight className="settings-chevron" size={17} aria-hidden="true" />
        : <span className="settings-switch" data-on={switchState || undefined} aria-hidden="true"><span /></span>}
    </button>
  )
}
