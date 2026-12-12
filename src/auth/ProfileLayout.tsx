import { Bell, ShieldCheck, SlidersHorizontal, UserRound } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import './profile.css'

const icons = { Account: UserRound, Preferences: SlidersHorizontal, Notifications: Bell, Security: ShieldCheck }
type Section = keyof typeof icons

export function ProfileLayout({ identity, panels, feedback, hidden }: {
  identity: ReactNode
  panels: Partial<Record<Section, ReactNode>>
  feedback?: ReactNode
  hidden?: boolean
}) {
  const [active, setActive] = useState<Section>('Account')
  const sections = Object.keys(icons) as Section[]
  return (
    <div className="profile-layout" hidden={hidden}>
      <header className="profile-heading"><h1>Profile</h1></header>
      <div className="profile-layout-grid">
        <div className="profile-rail">
          <div className="profile-summary">{identity}</div>
          <nav className="profile-nav" aria-label="Profile sections">
            {sections.filter(name => panels[name]).map(name => {
              const Icon = icons[name]
              return (
                <button key={name} type="button" aria-pressed={active === name} aria-controls={`profile-panel-${name}`}
                  onClick={() => setActive(name)}>
                  <Icon size={18} aria-hidden="true" />{name}
                </button>
              )
            })}
          </nav>
        </div>
        <div className="profile-content">
          {feedback}
          {sections.filter(name => panels[name]).map(name => (
            <section className="profile-panel" id={`profile-panel-${name}`} key={name} hidden={name !== active} aria-labelledby={`profile-heading-${name}`}>
              <h2 id={`profile-heading-${name}`}>{name}</h2>
              {panels[name]}
            </section>
          ))}
        </div>
      </div>
    </div>
  )
}
