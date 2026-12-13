import { ArrowDownLeft, ArrowUpRight, Bell, Car, ChevronRight, Coffee, Gift, Heart, ShoppingCart } from 'lucide-react'
import './dashboard-quick-cards.css'

const shortcuts = [
  { label: 'Food', icon: Coffee },
  { label: 'Transport', icon: Car },
  { label: 'Gifts', icon: Gift },
  { label: 'Health', icon: Heart },
  { label: 'Groceries', icon: ShoppingCart },
] as const

export type ShortcutLabel = typeof shortcuts[number]['label']

export function QuickActionsCard({ onAddExpense, onAddIncome, onCreateReminder }: {
  onAddExpense: () => void
  onAddIncome: () => void
  onCreateReminder: () => void
}) {
  const actions = [
    { title: 'Add expense', icon: ArrowUpRight, run: onAddExpense },
    { title: 'Add income', icon: ArrowDownLeft, run: onAddIncome },
    { title: 'Create reminder', icon: Bell, run: onCreateReminder, comingSoon: true },
  ]

  return (
    <section className="dash-quick-card" aria-labelledby="quick-actions-title">
      <h2 id="quick-actions-title">What would you like to add?</h2>
      <div className="dash-action-list">
        {actions.map(({ title, icon: Icon, run, comingSoon }) => (
          <button key={title} className="dash-action-row" type="button" onClick={run}>
            <span className="dash-action-icon"><Icon size={19} aria-hidden="true" /></span>
            <span className="dash-action-label">
              <strong>{title}</strong>
              {comingSoon && <small>Coming soon</small>}
            </span>
            <ChevronRight size={17} className="dash-action-arrow" aria-hidden="true" />
          </button>
        ))}
      </div>
    </section>
  )
}

export function SpendingStreakCard() {
  return (
    <section className="dash-quick-card" aria-labelledby="spending-streak-title">
      <h2 id="spending-streak-title">Daily spending streak</h2>
      <div className="dash-streak-content">
        <span className="dash-streak-flame" aria-hidden="true">🔥</span>
        <div>
          <strong>4 days</strong>
          <p>Personal best: 12 days</p>
          <p className="dash-streak-sample">Sample streak</p>
        </div>
      </div>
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
