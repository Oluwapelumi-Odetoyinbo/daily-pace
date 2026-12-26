import { ArrowDownLeft, ArrowUpRight, Car, Coffee, Gift, Heart, PiggyBank, ShoppingCart } from 'lucide-react'
import { SkeletonBar, SkeletonSection } from './Skeleton'
import './dashboard-quick-cards.css'

const shortcuts = [
  { label: 'Food', icon: Coffee },
  { label: 'Transport', icon: Car },
  { label: 'Gifts', icon: Gift },
  { label: 'Health', icon: Heart },
  { label: 'Groceries', icon: ShoppingCart },
] as const

export type ShortcutLabel = typeof shortcuts[number]['label']

export function QuickActionsCard({ onAddExpense, onAddIncome, onCreateSavingsPlan }: {
  onAddExpense: () => void
  onAddIncome: () => void
  onCreateSavingsPlan: () => void
}) {
  const actions = [
    { title: 'Expense', label: 'Add expense', icon: ArrowUpRight, run: onAddExpense },
    { title: 'Income', label: 'Add income', icon: ArrowDownLeft, run: onAddIncome },
    { title: 'Savings', label: 'Create savings plan', icon: PiggyBank, run: onCreateSavingsPlan },
  ]

  return (
    <section className="dash-quick-actions" aria-label="Quick actions">
      {actions.map(({ title, label, icon: Icon, run }) => (
        <button key={title} className="dash-quick-tile" type="button" onClick={run} aria-label={label}>
          <span className="dash-action-icon"><Icon size={20} aria-hidden="true" /></span>
          <span>{title}</span>
        </button>
      ))}
    </section>
  )
}

export type SpendingStreak = {
  days: number | string
  longestDays?: number | string
  todayQualified?: boolean
}

export function SpendingStreakCard({ streak, sample = false, loading = false, onConfirmNoSpend, confirming = false, feedback }: {
  streak?: SpendingStreak | null
  sample?: boolean
  loading?: boolean
  onConfirmNoSpend?: () => void
  confirming?: boolean
  feedback?: React.ReactNode
}) {
  const current = sample ? 4 : streak?.days
  const best = sample ? 12 : streak?.longestDays
  return (
    <section className="dash-quick-card" aria-labelledby="spending-streak-title">
      <h2 id="spending-streak-title">Daily spending streak</h2>
      <div className="dash-streak-content">
        <span className="dash-streak-flame" aria-hidden="true">🔥</span>
        <div>
          {current !== undefined ? <strong>{current} {Number(current) === 1 ? 'day' : 'days'}</strong>
            : loading ? (
              <SkeletonSection label="Loading streak…">
                <SkeletonBar width="5.5rem" height="1.1rem" radius=".45rem" />
                <SkeletonBar width="8rem" height=".75rem" style={{ marginTop: '.45rem' }} />
              </SkeletonSection>
            ) : <p>Streak unavailable</p>}
          {best !== undefined && <p>Personal best: {best} {Number(best) === 1 ? 'day' : 'days'}</p>}
          {sample && <p className="dash-streak-sample">Sample streak</p>}
          {streak?.todayQualified && <p>Today counts toward your streak.</p>}
        </div>
      </div>
      {onConfirmNoSpend && <button className="auth-text-action mt-3" type="button" disabled={confirming} onClick={onConfirmNoSpend}>
        {confirming ? 'Confirming…' : 'I didn’t spend anything today'}
      </button>}
      {feedback}
    </section>
  )
}

export function ExpenseCategoryCard({ actions, status }: {
  actions: Partial<Record<ShortcutLabel, () => void>>
  status?: React.ReactNode
}) {
  return (
    <section className="dash-quick-card" aria-labelledby="expense-category-title">
      <h2 id="expense-category-title">Add expense by category</h2>
      <ul className="dash-tile-list">
        {shortcuts.map(({ label, icon: Icon }) => (
          <li key={label}>
            <button className="dash-tile-button" type="button" onClick={actions[label]} disabled={!actions[label]}>
              <span className="dash-tile-icon" data-category={label}><Icon size={23} strokeWidth={2.3} aria-hidden="true" /></span>
              <span>{label}</span>
            </button>
          </li>
        ))}
      </ul>
      {status}
    </section>
  )
}
