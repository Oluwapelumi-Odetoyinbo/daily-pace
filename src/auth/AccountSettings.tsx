import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Bell, Camera, ChevronRight, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { SwitchToggle } from '../components/ui/SwitchToggle'
import './profile.css'
import { type ProfileSection } from './ProfileLayout'
import { failureMessage } from './accountFlows'
import { accountRequest, ApiError, clearSession, setProfile, signOut, type AccountProfile } from './session'
import { SkeletonBar, SkeletonSection } from '../Skeleton'

const spending = {
  notificationsEnabled: 'Spending notifications',
  dailySpendingReminder: 'Daily spending reminder',
  approachingLimitAlert: 'Approaching spending limit',
  overspendingAlert: 'Overspending alert',
  remainingBalanceReminder: 'Remaining allowance reminder',
  endOfDaySummary: 'End-of-day summary',
  weeklySpendingReport: 'Weekly spending report',
  savingsGoalReminder: 'Savings goal reminder',
  spendingStreakReminder: 'Spending streak reminder',
}
const personal = {
  personalRemindersEnabled: 'Personal reminders',
  upcomingReminderAlerts: 'Upcoming reminder alerts',
  overdueReminderAlerts: 'Overdue reminder alerts',
}
type Notifications = Record<keyof typeof spending | keyof typeof personal, boolean>
type Theme = 'light' | 'dark' | 'system'
const currencies = {
  NGN: 'Nigerian Naira', USD: 'US Dollar', GBP: 'British Pound', EUR: 'Euro',
  GHS: 'Ghanaian Cedi', CAD: 'Canadian Dollar', ZAR: 'South African Rand',
}
type Currency = keyof typeof currencies
type Preferences = { theme: Theme; currency: Currency; timezone: string; notifications: Notifications }
const timezones = Intl.supportedValuesOf?.('timeZone') ?? ['Africa/Lagos', 'Europe/London', 'America/New_York', 'Asia/Dubai']
const preferencesPath = '/api/users/me/preferences'
const avatarPath = '/api/users/me/profile-picture'
const accountLinks = [
  { section: 'Preferences', label: 'Preferences', icon: SlidersHorizontal },
  { section: 'Notifications', label: 'Notification Settings', icon: Bell },
  { section: 'Security', label: 'Security', icon: ShieldCheck },
] as const

export function AccountSettings({ profile, visible, active, onSelect, onRegionChange }: {
  profile: AccountProfile
  visible: boolean
  active: ProfileSection
  onSelect: (section: ProfileSection) => void
  onRegionChange: () => void
}) {
  const navigate = useNavigate()
  const [preferences, setPreferences] = useState<Preferences>()
  const [avatar, setAvatar] = useState<string>()
  const currentAvatar = useRef<string | undefined>(undefined)
  const [avatarRevision, setAvatarRevision] = useState(0)
  const [preferencesError, setPreferencesError] = useState('')
  const [preferencesRevision, setPreferencesRevision] = useState(0)
  const [avatarError, setAvatarError] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const [editor, setEditor] = useState<'details' | 'photo'>()
  const editorDialog = useRef<HTMLDialogElement>(null)
  const editorTitle = useId()
  const saving = useRef(false)

  useEffect(() => {
    let active = true
    accountRequest<Preferences>(preferencesPath).then(value => {
      if (active) setPreferences(value)
    }).catch(failure => { if (active) setPreferencesError(failureMessage(failure)) })
    return () => { active = false }
  }, [preferencesRevision])

  useEffect(() => {
    if (!profile.profilePictureUrl) {
      replaceAvatar()
      return
    }
    if (!visible || active !== 'Account') return
    const controller = new AbortController()
    accountRequest<Blob>(avatarPath, { method: 'GET', image: true, signal: controller.signal }).then(blob => {
      if (!controller.signal.aborted) {
        replaceAvatar(URL.createObjectURL(blob))
        setAvatarError('')
      }
    }).catch(failure => {
      if (!controller.signal.aborted) {
        setAvatarError(failure instanceof ApiError && failure.status === 404
          ? 'Your profile picture is unavailable.'
          : failureMessage(failure))
      }
    })
    return () => controller.abort()
  }, [profile.profilePictureUrl, avatarRevision, visible, active])

  useEffect(() => () => {
    if (currentAvatar.current) URL.revokeObjectURL(currentAvatar.current)
    currentAvatar.current = undefined
  }, [])

  useEffect(() => {
    const modal = editorDialog.current
    if (!modal) return
    if (visible && active === 'Account' && editor && !modal.open) modal.showModal()
    else if ((!visible || active !== 'Account' || !editor) && modal.open) modal.close()
  }, [editor, visible, active])

  useEffect(() => {
    setError('')
    setMessage('')
  }, [active, visible])

  function replaceAvatar(next?: string) {
    if (currentAvatar.current) URL.revokeObjectURL(currentAvatar.current)
    currentAvatar.current = next
    setAvatar(next)
  }

  function openEditor(next: 'details' | 'photo') {
    setError('')
    setMessage('')
    setEditor(next)
  }

  function closeEditor() {
    setError('')
    setEditor(undefined)
  }

  useEffect(() => {
    if (!preferences) return
    const system = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const theme = preferences.theme === 'system' ? (system.matches ? 'dark' : 'light') : preferences.theme
      document.documentElement.dataset.theme = theme
      try { localStorage.setItem('daily-pace-theme', theme) } catch { /* The theme still applies for this visit. */ }
    }
    apply()
    system.addEventListener('change', apply)
    return () => system.removeEventListener('change', apply)
  }, [preferences?.theme])

  async function save(action: () => Promise<void>, success = 'Saved.') {
    if (saving.current) return
    saving.current = true
    setPending(true)
    setMessage('')
    setError('')
    try {
      await action()
      setMessage(success)
    } catch (failure) {
      setError(failureMessage(failure))
    } finally {
      saving.current = false
      setPending(false)
    }
  }

  function submitProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const firstName = String(data.get('firstName') ?? '').trim()
    const lastName = String(data.get('lastName') ?? '').trim()
    const nickname = String(data.get('nickname') ?? '').trim()
    if (!firstName || !lastName) {
      setError('Enter your first and last names.')
      return
    }
    void save(async () => {
      setProfile(await accountRequest<AccountProfile>('/api/users/me', {
        method: 'PUT', body: { firstName, lastName, nickname: nickname || null },
      }))
      closeEditor()
    }, 'Profile updated.')
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const file = data.get('file')
    if (!(file instanceof File) || !file.size) return
    if (file.size > 5_242_880 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Choose a JPEG, PNG, or WebP image up to 5 MiB.')
      return
    }
    void save(async () => {
      setProfile(await accountRequest<AccountProfile>(avatarPath, { method: 'POST', body: data }))
      setAvatarRevision(value => value + 1)
      setAvatarError('')
      closeEditor()
    }, 'Profile picture saved.')
  }

  function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    if (data.get('newPassword') !== data.get('confirmPassword')) {
      setError('The new passwords must match.')
      return
    }
    void save(async () => {
      await accountRequest<void>('/api/auth/change-password', { method: 'POST', body: Object.fromEntries(data) })
      clearSession()
      navigate('/login', { replace: true, state: { email: profile.email, resetComplete: true } })
    })
  }

  function setTheme(theme: Theme) {
    void save(async () => {
      const result = await accountRequest<{ theme: Theme }>(preferencesPath + '/theme', { method: 'PUT', body: { theme } })
      setPreferences(current => current && { ...current, theme: result.theme })
    })
  }

  function setNotification(key: keyof Notifications, enabled: boolean) {
    if (!preferences) return
    const body: Notifications = { ...preferences.notifications, [key]: enabled }
    void save(async () => {
      setPreferences(await accountRequest<Preferences>(preferencesPath + '/notifications', { method: 'PUT', body }))
    })
  }

  function notificationGroup(labels: typeof spending | typeof personal, master: keyof Notifications) {
    if (!preferences) return null
    return (Object.entries(labels) as [keyof Notifications, string][]).map(([key, text]) => (
      <ProfileSwitchRow key={key} label={text}
        disabled={pending || (master !== key && !preferences.notifications[master])}
        checked={preferences.notifications[key]}
        onChange={value => setNotification(key, value)} />
    ))
  }

  function logout() {
    void save(async () => {
      const confirmed = await signOut()
      navigate('/login', { replace: true, state: { localSignOut: !confirmed } })
    })
  }

  const panels = {
        Account: <>
          <div className="profile-summary">
            <div className="profile-photo">
              {avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{profile.firstName[0]}{profile.lastName[0]}</span>}
              <button type="button" className="profile-photo-edit" aria-label="Change profile picture" aria-haspopup="dialog" onClick={() => openEditor('photo')}>
                <Camera size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="profile-summary-copy">
              <strong>{profile.firstName} {profile.lastName}</strong>
              {profile.nickname && <p>Nickname · {profile.nickname}</p>}
              <p>{profile.email}</p>
              <p className="account-verification" data-verified={profile.isEmailVerified === true || undefined}>
                {profile.isEmailVerified === true ? 'Email verified' : profile.isEmailVerified === false ? 'Email unverified' : 'Email verification unavailable'}
              </p>
            </div>
          </div>
          <button className="auth-text-action account-edit" type="button" aria-haspopup="dialog" onClick={() => openEditor('details')}>Edit profile</button>
          <nav className="account-links" aria-label="Account settings">
            {accountLinks.map(({ section, label, icon: Icon }) => (
              <button type="button" key={section} onClick={() => onSelect(section)}>
                <Icon size={18} aria-hidden="true" /><span>{label}</span><ChevronRight size={17} aria-hidden="true" />
              </button>
            ))}
          </nav>
          <div className="profile-footer">
            <button className="profile-logout" type="button" disabled={pending} onClick={logout}>Log out</button>
          </div>
        </>,
        Preferences: <>
        {preferencesError && <p className="auth-error" role="alert">{preferencesError}{' '}
          <button className="auth-text-action" onClick={() => { setPreferencesError(''); setPreferencesRevision(value => value + 1) }}>Retry</button>
        </p>}
        {!preferences && !preferencesError && <PreferencesSkeleton />}
          {preferences && (
            <section className="account-block">
              <h3>Appearance</h3>
              <ProfileSwitchRow label="Match device theme" description="Follow your phone or computer setting"
                checked={preferences.theme === 'system'} disabled={pending}
                onChange={checked => setTheme(checked ? 'system' : 'light')} />
              <ProfileSwitchRow label="Dark mode" description="Use the dark appearance"
                checked={preferences.theme === 'dark'} disabled={pending || preferences.theme === 'system'}
                onChange={checked => setTheme(checked ? 'dark' : 'light')} />
            </section>
          )}
      {preferences && <section className="account-block" aria-labelledby="regional-preferences">
        <h3 id="regional-preferences">Regional settings</h3>
        <label className="profile-setting">Currency
          <select className="ml-auto min-w-0" value={preferences.currency} disabled={pending} onChange={event => {
            const currency = event.currentTarget.value as Currency
            void save(async () => {
              setPreferences(await accountRequest<Preferences>(preferencesPath + '/currency', { method: 'PUT', body: { currency } }))
              onRegionChange()
            }, 'Currency saved.')
          }}>
            {Object.entries(currencies).map(([code, name]) => <option key={code} value={code}>{name} ({code})</option>)}
          </select>
        </label>
        <p className="text-muted">Applies to future records. Existing amounts keep their original currency.</p>
        <form className="auth-form" key={preferences.timezone} onSubmit={event => {
          event.preventDefault()
          const timezone = String(new FormData(event.currentTarget).get('timezone')).trim()
          void save(async () => {
            setPreferences(await accountRequest<Preferences>(preferencesPath + '/timezone', { method: 'PUT', body: { timezone } }))
            onRegionChange()
          }, 'Timezone saved.')
        }}>
          <label className="register-field">Timezone
            <input className="auth-field px-4" name="timezone" list="account-timezones" defaultValue={preferences.timezone}
              placeholder="Search cities or regions" maxLength={100} required />
          </label>
          <datalist id="account-timezones">
            {[...new Set([preferences.timezone, ...timezones])].map(zone => <option key={zone} value={zone}>{zone.replaceAll('_', ' ').replaceAll('/', ' / ')}</option>)}
          </datalist>
          <button className="welcome-action welcome-action-primary" disabled={pending}>Save timezone</button>
        </form>
      </section>}
        </>,
        Notifications: <>
          {preferencesError && <p className="auth-error" role="alert">{preferencesError}{' '}
            <button className="auth-text-action" onClick={() => { setPreferencesError(''); setPreferencesRevision(value => value + 1) }}>Retry</button>
          </p>}
          {!preferences && !preferencesError && <PreferencesSkeleton blocks={2} rows={3} />}
          {preferences && <>
            <section className="account-block"><h3>Spending</h3>{notificationGroup(spending, 'notificationsEnabled')}</section>
            <section className="account-block"><h3>Personal reminders</h3>{notificationGroup(personal, 'personalRemindersEnabled')}</section>
          </>}
        </>,
        Security: <>
          <form className="auth-form account-block" onSubmit={changePassword}>
            <h3>Change password</h3>
            {([['currentPassword', 'Current password'], ['newPassword', 'New password'], ['confirmPassword', 'Confirm password']] as const).map(([key, label]) => (
              <label className="register-field" key={key}>{label}
                <input className="auth-field px-4" name={key} type="password" autoComplete={key === 'currentPassword' ? 'current-password' : 'new-password'} minLength={key === 'currentPassword' ? undefined : 8} maxLength={128} required />
              </label>
            ))}
            <button className="welcome-action welcome-action-primary" disabled={pending}>Change password</button>
          </form>
          <div className="profile-footer">
            <button className="auth-text-action" disabled={pending} onClick={() => {
              if (!window.confirm('Log out of Daily Pace on every device, including this one?')) return
              void save(async () => {
                await accountRequest<void>('/api/auth/logout-all', { method: 'POST' })
                clearSession()
                navigate('/login', { replace: true })
              })
            }}>Log out of all devices</button>
          </div>
        </>,
  }

  return (
    <section className="account-screen" hidden={!visible} aria-labelledby="dash-page-title">
      {error && !editor && <p className="auth-error account-banner" role="alert">{error}</p>}
      {message && <p className="account-banner" role="status">{message}</p>}
      <div className="account-sheet">{panels[active]}</div>
      <dialog className="record-dialog profile-edit-dialog" aria-labelledby={editorTitle} ref={editorDialog}
        onCancel={event => {
          event.preventDefault()
          if (!pending) closeEditor()
        }}>
        {editor && <div className="account-sheet account-sheet-dialog">
          <h2 id={editorTitle}>{editor === 'details' ? 'Edit profile' : 'Change profile picture'}</h2>
          {error && <p className="auth-error" role="alert">{error}</p>}
          {editor === 'details' ? <form className="auth-form" onSubmit={submitProfile}>
            <div className="profile-fields">
            {([['firstName', 'First name', 100], ['lastName', 'Last name', 100], ['nickname', 'Nickname', 30]] as const).map(([key, label, maxLength]) => (
              <label className="register-field" key={key}>{label}
                <input className="auth-field px-4" name={key} defaultValue={profile[key] ?? ''} maxLength={maxLength} required={key !== 'nickname'} />
              </label>
            ))}
            </div>
            <button className="welcome-action welcome-action-primary" disabled={pending}>Save profile</button>
          </form> : <form className="auth-form" onSubmit={upload}>
            {avatarError && <p className="auth-error" role="alert">{avatarError}{' '}
              <button type="button" className="auth-text-action" onClick={() => setAvatarRevision(value => value + 1)}>Retry photo</button>
            </p>}
            <label className="register-field">JPEG, PNG or WebP, up to 5 MiB
              <input type="file" name="file" accept="image/jpeg,image/png,image/webp" required />
            </label>
            <button className="welcome-action welcome-action-primary" disabled={pending}>Upload picture</button>
            {profile.profilePictureUrl && <button className="auth-text-action" type="button" disabled={pending} onClick={() => {
              if (!window.confirm('Remove your profile picture?')) return
              void save(async () => {
                await accountRequest<void>(avatarPath, { method: 'DELETE' })
                setProfile({ ...profile, profilePictureUrl: null })
                setAvatarError('')
                closeEditor()
              }, 'Profile picture removed.')
            }}>Remove picture</button>}
          </form>}
          <button className="auth-text-action account-edit" type="button" disabled={pending} onClick={closeEditor}>Cancel</button>
        </div>}
      </dialog>
    </section>
  )
}

function PreferencesSkeleton({ blocks = 1, rows = 2 }: { blocks?: number; rows?: number }) {
  return (
    <SkeletonSection label="Loading preferences…" className="skeleton-stack">
      {Array.from({ length: blocks }, (_, block) => (
        <section className="account-block" key={block}>
          <SkeletonBar width="38%" height="1rem" radius=".45rem" />
          {Array.from({ length: rows }, (_, row) => (
            <div className="skeleton-row-between" key={row} style={{ marginTop: '.9rem' }}>
              <div>
                <SkeletonBar width="9rem" height=".9rem" radius=".4rem" />
                <SkeletonBar width="12rem" height=".7rem" style={{ marginTop: '.4rem', maxWidth: '55vw' }} />
              </div>
              <SkeletonBar width="3rem" height="1.7rem" radius="999px" />
            </div>
          ))}
        </section>
      ))}
    </SkeletonSection>
  )
}

function ProfileSwitchRow({ label, description, checked, disabled, onChange }: {
  label: string
  description?: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <div className="profile-switch-row">
      <div>
        <p className="profile-switch-label">{label}</p>
        {description && <p className="profile-switch-hint">{description}</p>}
      </div>
      <SwitchToggle label={label} checked={checked} disabled={disabled} onChange={onChange} />
    </div>
  )
}
