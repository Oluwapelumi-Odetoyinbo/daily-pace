import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ProfileLayout, type ProfileSection } from './ProfileLayout'
import { AllowanceEditor } from '../budgets/AllowanceEditor'
import { failureMessage } from './accountFlows'
import { accountRequest, ApiError, clearSession, setProfile, signOut, type AccountProfile } from './session'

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

export function AccountSettings({ profile, visible, active, onSelect, allowanceFocusRequest, onBackFromAllowance }: {
  profile: AccountProfile
  visible: boolean
  active: ProfileSection
  onSelect: (section: ProfileSection) => void
  allowanceFocusRequest: number
  onBackFromAllowance?: () => void
}) {
  const navigate = useNavigate()
  const [preferences, setPreferences] = useState<Preferences>()
  const [avatar, setAvatar] = useState<string>()
  const [avatarRevision, setAvatarRevision] = useState(0)
  const [preferencesError, setPreferencesError] = useState('')
  const [preferencesRevision, setPreferencesRevision] = useState(0)
  const [avatarError, setAvatarError] = useState('')
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const saving = useRef(false)

  useEffect(() => {
    let active = true
    accountRequest<Preferences>(preferencesPath).then(value => {
      if (active) setPreferences(value)
    }).catch(failure => { if (active) setPreferencesError(failureMessage(failure)) })
    return () => { active = false }
  }, [preferencesRevision])

  useEffect(() => {
    if (!profile.profilePictureUrl) return
    let active = true
    let url: string | undefined
    accountRequest<Blob>(avatarPath, { method: 'GET', image: true }).then(blob => {
      if (active) {
        url = URL.createObjectURL(blob)
        setAvatar(url)
      }
    }).catch(failure => {
      if (active && !(failure instanceof ApiError && failure.status === 404)) setAvatarError(failureMessage(failure))
    })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
      setAvatar(undefined)
    }
  }, [profile.profilePictureUrl, avatarRevision])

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
    const nickname = String(data.get('nickname')).trim()
    void save(async () => {
      setProfile(await accountRequest<AccountProfile>('/api/users/me', {
        method: 'PUT', body: { firstName: String(data.get('firstName')).trim(), lastName: String(data.get('lastName')).trim(), nickname: nickname || null },
      }))
    })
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
      form.reset()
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

  function notificationGroup(labels: typeof spending | typeof personal, master: keyof Notifications) {
    if (!preferences) return null
    return (Object.entries(labels) as [keyof Notifications, string][]).map(([key, label]) => (
      <label className="profile-toggle" key={key}>
        {label}
        <input type="checkbox" checked={preferences.notifications[key]} disabled={pending || (master !== key && !preferences.notifications[master])}
          onChange={event => {
            const body: Notifications = { ...preferences.notifications, [key]: event.currentTarget.checked }
            void save(async () => {
              setPreferences(await accountRequest<Preferences>(preferencesPath + '/notifications', { method: 'PUT', body }))
            })
          }} />

      </label>
    ))
  }

  return (
    <ProfileLayout
      hidden={!visible}
      active={active}
      onSelect={onSelect}
      identity={<>
        <div className="profile-photo">{avatar ? <img src={avatar} alt="" /> : <span aria-hidden="true">{profile.firstName[0]}{profile.lastName[0]}</span>}</div>
        <div className="profile-summary-copy"><strong>{profile.firstName} {profile.lastName}</strong><p>{profile.email}</p></div>
      </>}
      feedback={<>
        {error && <p className="auth-error profile-status" role="alert">{error}</p>}
        <p className="profile-status" role="status">{message}</p>
      </>}
      panels={{
        Account: <>
          <form className="auth-form" onSubmit={submitProfile}>
            <h3>Personal information</h3>
            <div className="profile-fields">
            {([['firstName', 'First name', 100], ['lastName', 'Last name', 100], ['nickname', 'Nickname', 30]] as const).map(([key, label, maxLength]) => (
              <label className="register-field" key={key}>{label}
                <input className="auth-field px-4" name={key} defaultValue={profile[key] ?? ''} maxLength={maxLength} required={key !== 'nickname'} />
              </label>
            ))}
            </div>
            <button className="welcome-action welcome-action-primary" disabled={pending}>Save profile</button>
          </form>
          <form className="auth-form" onSubmit={upload}>
            <h3>Profile picture</h3>
            {avatarError && <p className="auth-error" role="alert">{avatarError}</p>}
            <label className="register-field">JPEG, PNG or WebP, up to 5 MiB
              <input type="file" name="file" accept="image/jpeg,image/png,image/webp" required />
            </label>
            <button className="welcome-action welcome-action-primary" disabled={pending}>Upload picture</button>
            {profile.profilePictureUrl && <button className="auth-text-action" type="button" disabled={pending} onClick={() => void save(async () => {
              await accountRequest<void>(avatarPath, { method: 'DELETE' })
              setProfile({ ...profile, profilePictureUrl: null })
              setAvatarError('')
            }, 'Profile picture removed.')}>Remove picture</button>}
          </form>
        </>,
        Preferences: <>
        {preferences && <AllowanceEditor active={visible && active === 'Preferences'} currency={preferences.currency}
          timezone={preferences.timezone} focusRequest={allowanceFocusRequest} />}
        {onBackFromAllowance && <button className="auth-text-action plan-link" type="button" onClick={onBackFromAllowance}>‹ Back to spending overview</button>}
        {preferencesError && <p className="auth-error" role="alert">{preferencesError}{' '}
          <button className="auth-text-action" onClick={() => { setPreferencesError(''); setPreferencesRevision(value => value + 1) }}>Retry</button>
        </p>}
        {!preferences && !preferencesError && <p role="status">Loading preferences…</p>}
          {preferences && (
            <section className="settings-section">
              <h3>Appearance</h3>
          <label className="profile-setting">Theme
            <select value={preferences.theme} disabled={pending} onChange={event => {
              const theme = event.currentTarget.value as Theme
              void save(async () => {
                const result = await accountRequest<{ theme: Theme }>(preferencesPath + '/theme', { method: 'PUT', body: { theme } })
                setPreferences(current => current && { ...current, theme: result.theme })
              })
            }}>
              <option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
            </select>
          </label>
            </section>
          )}
      {preferences && <section className="settings-section" aria-labelledby="regional-preferences">
        <h3 id="regional-preferences">Regional settings</h3>
        <label className="profile-setting">Currency
          <select className="ml-auto min-w-0" value={preferences.currency} disabled={pending} onChange={event => {
            const currency = event.currentTarget.value as Currency
            void save(async () => {
              setPreferences(await accountRequest<Preferences>(preferencesPath + '/currency', { method: 'PUT', body: { currency } }))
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
          <section className="settings-section">
            <h3>Financial categories</h3>
      <Link className="auth-text-action" to="/categories">Manage financial categories</Link>
          </section>
        </>,
        Notifications: <>
        {preferencesError && <p className="auth-error" role="alert">{preferencesError}{' '}
          <button className="auth-text-action" onClick={() => { setPreferencesError(''); setPreferencesRevision(value => value + 1) }}>Retry</button>
        </p>}
        {!preferences && !preferencesError && <p role="status">Loading preferences…</p>}
          {preferences && <>
            <p className="text-muted">Preferences are saved to your account. Reminder delivery is still upcoming.</p>
            <section><h3>Spending</h3>{notificationGroup(spending, 'notificationsEnabled')}</section>
            <section><h3>Personal reminders</h3>{notificationGroup(personal, 'personalRemindersEnabled')}</section>
          </>}
        </>,
        Security: <>
          <form className="auth-form" onSubmit={changePassword}>
            <h3>Change password</h3>
            {([['currentPassword', 'Current password'], ['newPassword', 'New password'], ['confirmPassword', 'Confirm password']] as const).map(([key, label]) => (
              <label className="register-field" key={key}>{label}
                <input className="auth-field px-4" name={key} type="password" autoComplete={key === 'currentPassword' ? 'current-password' : 'new-password'} minLength={key === 'currentPassword' ? undefined : 8} maxLength={128} required />
              </label>
            ))}
            <button className="welcome-action welcome-action-primary" disabled={pending}>Change password</button>
          </form>
      <div className="profile-footer">
        <button className="profile-logout" disabled={pending} onClick={() => void save(async () => {
          const confirmed = await signOut()
          navigate('/login', { replace: true, state: { localSignOut: !confirmed } })
        })}>Log out</button>
        <button className="auth-text-action" disabled={pending} onClick={() => {
          if (!window.confirm('Log out of Daily Pace on every device?')) return
          void save(async () => {
            await accountRequest<void>('/api/auth/logout-all', { method: 'POST' })
            clearSession()
            navigate('/login', { replace: true })
          })
        }}>Log out of all devices</button>
      </div>
        </>,
      }}
    />
  )
}
