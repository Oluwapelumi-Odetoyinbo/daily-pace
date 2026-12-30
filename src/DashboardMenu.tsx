import { Bell, ChartColumn, ChevronLeft, ChevronRight, CreditCard, Gauge, Landmark, Menu, PiggyBank, Plus, ShieldCheck, SlidersHorizontal, Tags, UserRound, Wallet, X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

const groups = [
  { label: 'Money', items: [
    { label: 'Transactions', section: 'Transactions', icon: CreditCard },
    { label: 'Expenses', section: 'Expenses', icon: CreditCard },
    { label: 'Income', section: 'Income', icon: Wallet },
    { label: 'Financial categories', section: 'Categories', icon: Tags },
  ] },
  { label: 'Planning', items: [
    { label: 'Notifications', section: 'Inbox', icon: Bell },
    { label: 'Budgets', section: 'Budgets', icon: Landmark },
    { label: 'Daily allowance', section: 'Allowance', icon: Wallet },
    { label: 'Reminders', section: 'Reminders', icon: Bell },
    { label: 'Savings', section: 'Savings', icon: PiggyBank },
  ] },
  { label: 'Insights', items: [
    { label: 'Analytics', section: 'Insights', icon: ChartColumn },
    { label: 'Pace Score', section: 'Pace Score', icon: Gauge },
  ] },
  { label: 'Account', items: [
    { label: 'Profile', section: 'Profile', icon: UserRound },
    { label: 'Preferences', section: 'Preferences', icon: SlidersHorizontal },
    { label: 'Notification Settings', section: 'Notifications', icon: Bell },
    { label: 'Security', section: 'Security', icon: ShieldCheck },
  ] },
] as const

export type MenuSection = typeof groups[number]['items'][number]['section']

const addItems = [
  { label: 'Add expense', section: 'Expenses', icon: CreditCard },
  { label: 'Add income', section: 'Income', icon: Wallet },
  { label: 'Create savings plan', section: 'Savings', icon: PiggyBank },
] as const

export function DashboardMenu({ active, onSelect, add = false, title, homeHeader = false, onBack, backLabel = 'Back to Home', bell }: {
  active?: string; onSelect: (section: MenuSection) => void; add?: boolean; title?: string; homeHeader?: boolean
  onBack?: () => void; backLabel?: string; bell?: ReactNode
}) {
  return add ? <AddMenu onSelect={onSelect} /> : <NavigationDrawer active={active} onSelect={onSelect} title={title} homeHeader={homeHeader} onBack={onBack} backLabel={backLabel} bell={bell} />
}

function AddMenu({ onSelect }: { onSelect: (section: MenuSection) => void }) {
  const disclosure = useRef<HTMLDetailsElement>(null)
  const toggle = useRef<HTMLElement>(null)

  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const menu = disclosure.current
      if (menu?.open && event.target instanceof Node && !menu.contains(event.target)) menu.open = false
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => document.removeEventListener('pointerdown', closeOutside)
  }, [])

  return (
    <details className="dash-menu dash-add-menu" ref={disclosure} onKeyDown={event => {
      if (event.key !== 'Escape' || !event.currentTarget.open) return
      event.preventDefault()
      event.currentTarget.open = false
      toggle.current?.focus()
    }}>
      <summary className="dash-nav-add" ref={toggle}><Plus size={22} aria-hidden="true" /><span>Add</span></summary>
      <nav className="dash-menu-panel" aria-label="Add actions">
        {addItems.map(({ label, section, icon: Icon }) => (
          <button type="button" key={section} onClick={() => {
            if (disclosure.current) disclosure.current.open = false
            toggle.current?.focus()
            onSelect(section)
          }}>
            <Icon size={18} aria-hidden="true" />{label}
          </button>
        ))}
      </nav>
    </details>
  )
}

function NavigationDrawer({ active, onSelect, title, homeHeader, onBack, backLabel, bell }: {
  active?: string; onSelect: (section: MenuSection) => void; title?: string; homeHeader?: boolean; onBack?: () => void; backLabel: string; bell?: ReactNode
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  return (
    <header className={onBack ? 'dash-menu-header dash-menu-header-balanced' : 'dash-menu-header'} data-home-header={homeHeader || undefined}>
      <div className="dash-menu-inner">
        {onBack && <button className="dash-header-back" type="button" aria-label={backLabel} onClick={onBack}><ChevronLeft size={22} aria-hidden="true" /></button>}
        {title && <h1 className="dash-page-title" id="dash-page-title">{title}</h1>}
        <div className="dash-menu-actions">
          {bell}
          <button className="dash-menu-toggle" type="button" aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>
            <Menu size={22} aria-hidden="true" /><span className="dash-menu-label">Menu</span>
          </button>
        </div>
      </div>
      <dialog className="dash-menu-drawer" ref={dialog} aria-labelledby={titleId}>
        <div className="dash-drawer-heading">
          <h2 id={titleId}>Menu</h2>
          <button className="dash-icon" type="button" aria-label="Close menu" onClick={() => dialog.current?.close()}>
            <X size={22} aria-hidden="true" />
          </button>
        </div>
        <nav className="dash-drawer-nav" aria-label="Dashboard destinations">
          {groups.map(group => (
            <section className="dash-drawer-group" key={group.label}>
              <h3>{group.label}</h3>
              <ul>
                {group.items.map(({ label, section, icon: Icon }) => (
                  <li key={section}>
                    <button type="button" aria-current={active === section ? 'page' : undefined} onClick={() => {
                      dialog.current?.close()
                      onSelect(section)
                    }}>
                      <Icon size={19} aria-hidden="true" /><span>{label}</span><ChevronRight size={17} aria-hidden="true" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </nav>
      </dialog>
    </header>
  )
}
