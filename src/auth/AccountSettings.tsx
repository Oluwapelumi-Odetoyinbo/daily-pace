import { type FormEvent, useEffect, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Bell, Camera, ChevronRight, ShieldCheck, SlidersHorizontal } from 'lucide-react'
import { SwitchToggle } from '../components/ui/SwitchToggle'
import './profile.css'
import { type ProfileSection } from './ProfileLayout'
import { failureMessage } from './accountFlows'
import { accountRequest, ApiError, setProfile, signOut, type AccountProfile } from './session'
import { SkeletonBar, SkeletonSection } from '../Skeleton'
import { DeviceNotifications } from '../notifications/DeviceNotifications'
import { disablePushForLogout } from '../notifications/push'

type Notifications = {
  notificationsEnabled: boolean
  dailySpendingReminder: boolean
  approachingLimitAlert: boolean
  overspendingAlert: boolean
  remainingBalanceReminder: boolean
  endOfDaySummary: boolean
  weeklySpendingReport: boolean
  savingsGoalReminder: boolean
  spendingStreakReminder: boolean
  personalRemindersEnabled: boolean
  upcomingReminderAlerts: boolean
  overdueReminderAlerts: boolean
}
type NotificationSchedule = {
  incomeReminder: boolean
  expenseReminder: boolean
  financialCheckIn: boolean
  savingsContributionReminder: boolean
  missedContributionAlert: boolean
  partialContributionAlert: boolean
  savingsMilestones: boolean
  savingsCompletion: boolean
  incomeTime: string
  expenseTime: string
  checkInTime: string
  endOfDayTime: string
  weeklyTime: string
  contributionAlertTime: string
}
type ScheduleSwitch = 'incomeReminder' | 'expenseReminder' | 'financialCheckIn'
  | 'savingsContributionReminder' | 'missedContributionAlert' | 'partialContributionAlert'
  | 'savingsMilestones' | 'savingsCompletion'
type ScheduleTime = 'incomeTime' | 'expenseTime' | 'checkInTime'
  | 'endOfDayTime' | 'weeklyTime' | 'contributionAlertTime'
// Documented defaults, used only when an older response omits `schedule`.
// Saves always merge edits into the latest schedule and send all 14 fields,
// because the schedule PUT resets omitted values to these defaults.
const defaultSchedule: NotificationSchedule = {
  incomeReminder: true, expenseReminder: true, financialCheckIn: true,
  savingsContributionReminder: true, missedContributionAlert: true,
  partialContributionAlert: true, savingsMilestones: true, savingsCompletion: true,
  incomeTime: '12:00', expenseTime: '16:00', checkInTime: '20:00',
  endOfDayTime: '21:00', weeklyTime: '21:00', contributionAlertTime: '09:00',
}
function scheduleOf(preferences: Preferences): NotificationSchedule {
  const schedule = preferences.schedule
  if (!schedule) return { ...defaultSchedule }
  return {
    incomeReminder: schedule.incomeReminder, expenseReminder: schedule.expenseReminder,
    financialCheckIn: schedule.financialCheckIn,
    savingsContributionReminder: schedule.savingsContributionReminder,
    missedContributionAlert: schedule.missedContributionAlert,
    partialContributionAlert: schedule.partialContributionAlert,
    savingsMilestones: schedule.savingsMilestones, savingsCompletion: schedule.savingsCompletion,
    incomeTime: schedule.incomeTime, expenseTime: schedule.expenseTime,
    checkInTime: schedule.checkInTime, endOfDayTime: schedule.endOfDayTime,
    weeklyTime: schedule.weeklyTime, contributionAlertTime: schedule.contributionAlertTime,
  }
}
const validTime = (value: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
type Theme = 'light' | 'dark' | 'system'
const currencies = {
  NGN: 'Nigerian Naira', USD: 'US Dollar', GBP: 'British Pound', EUR: 'Euro',
  GHS: 'Ghanaian Cedi', CAD: 'Canadian Dollar', ZAR: 'South African Rand',
}
type Currency = keyof typeof currencies
type Preferences = {
  theme: Theme; currency: Currency; timezone: string
  notifications: Notifications; schedule?: NotificationSchedule
}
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
  // Notification/schedule edits apply optimistically and save through a
  // serialized queue, so rapid toggles coalesce instead of racing. Unsaved
  // desired values stay visible (and retryable) if a save fails.
  const [notificationSaving, setNotificationSaving] = useState(false)
  const [notificationError, setNotificationError] = useState('')
  const desired = useRef<{ notifications?: Notifications; schedule?: NotificationSchedule }>({})
  const notificationQueue = useRef<Promise<void>>(Promise.resolve())
  const notificationSaves = useRef(0)

  useEffect(() => {
    let active = true
    accountRequest<Preferences>(preferencesPath).then(value => {
      if (active) applyPreferences(value)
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

  // Replace cached preferences with a server response without clobbering
  // notification/schedule edits that have not saved yet.
  function applyPreferences(next: Preferences) {
    setPreferences({
      ...next,
      notifications: desired.current.notifications ?? next.notifications,
      schedule: desired.current.schedule ?? next.schedule,
    })
  }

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
      // A successful change revokes every session server-side, so remove
      // this device's push registration first while the session works.
      // (If the change then fails, device notifications can be re-enabled
      // in settings.) signOut also DELETEs the web session to clear the
      // cookie; that is best-effort if the server already revoked it.
      await disablePushForLogout(profile.id)
      await accountRequest<void>('/api/auth/change-password', { method: 'POST', body: Object.fromEntries(data) })
      await signOut()
      navigate('/login', { replace: true, state: { email: profile.email, resetComplete: true } })
    })
  }

  function setTheme(theme: Theme) {
    void save(async () => {
      const result = await accountRequest<{ theme: Theme }>(preferencesPath + '/theme', { method: 'PUT', body: { theme } })
      setPreferences(current => current && { ...current, theme: result.theme })
    })
  }

  function queueNotificationSave(kind: 'notifications' | 'schedule') {
    notificationSaves.current += 1
    setNotificationSaving(true)
    notificationQueue.current = notificationQueue.current.then(async () => {
      try {
        const body = desired.current[kind]
        if (!body) return
        const result = await accountRequest<Preferences>(
          preferencesPath + (kind === 'notifications' ? '/notifications' : '/notifications/schedule'),
          { method: 'PUT', body })
        if (desired.current[kind] === body) desired.current[kind] = undefined
        setNotificationError('')
        applyPreferences(result)
      } catch (failure) {
        // Keep the attempted values on screen; Retry re-queues them.
        setNotificationError(failureMessage(failure))
      } finally {
        notificationSaves.current -= 1
        if (!notificationSaves.current) setNotificationSaving(false)
      }
    })
  }

  function retryNotificationSaves() {
    setNotificationError('')
    if (desired.current.notifications) queueNotificationSave('notifications')
    if (desired.current.schedule) queueNotificationSave('schedule')
  }

  function setNotification(key: keyof Notifications, enabled: boolean) {
    if (!preferences) return
    const body: Notifications = { ...preferences.notifications, [key]: enabled }
    desired.current.notifications = body
    setPreferences({ ...preferences, notifications: body })
    queueNotificationSave('notifications')
  }

  function setSchedule(patch: Partial<NotificationSchedule>) {
    if (!preferences) return
    const body: NotificationSchedule = { ...scheduleOf(preferences), ...patch }
    desired.current.schedule = body
    setPreferences({ ...preferences, schedule: body })
    queueNotificationSave('schedule')
  }

  function notificationRow(key: keyof Notifications, label: string, disabled = false) {
    if (!preferences) return null
    return (
      <ProfileSwitchRow key={key} label={label} disabled={disabled}
        checked={preferences.notifications[key]}
        onChange={value => setNotification(key, value)} />
    )
  }

  function scheduleRow(key: ScheduleSwitch, label: string, disabled: boolean,
    time?: { key: ScheduleTime; label: string }) {
    if (!preferences) return null
    const schedule = scheduleOf(preferences)
    return (
      <ProfileTimedSwitchRow key={key} label={label} disabled={disabled}
        checked={schedule[key]} onChange={value => setSchedule({ [key]: value })}
        time={time && {
          label: time.label, value: schedule[time.key],
          disabled: disabled || !schedule[key],
          onChange: value => { if (validTime(value)) setSchedule({ [time.key]: value }) },
        }} />
    )
  }

  // A notification switch (end-of-day / weekly) paired with its schedule time.
  function summaryRow(key: 'endOfDaySummary' | 'weeklySpendingReport', label: string,
    timeKey: ScheduleTime, timeLabel: string, disabled: boolean) {
    if (!preferences) return null
    const schedule = scheduleOf(preferences)
    return (
      <ProfileTimedSwitchRow key={key} label={label} disabled={disabled}
        checked={preferences.notifications[key]}
        onChange={value => setNotification(key, value)}
        time={{
          label: timeLabel, value: schedule[timeKey],
          disabled: disabled || !preferences.notifications[key],
          onChange: value => { if (validTime(value)) setSchedule({ [timeKey]: value }) },
        }} />
    )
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
              applyPreferences(await accountRequest<Preferences>(preferencesPath + '/currency', { method: 'PUT', body: { currency } }))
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
            applyPreferences(await accountRequest<Preferences>(preferencesPath + '/timezone', { method: 'PUT', body: { timezone } }))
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
          <DeviceNotifications accountId={profile.id} />
          {preferencesError && <p className="auth-error" role="alert">{preferencesError}{' '}
            <button className="auth-text-action" onClick={() => { setPreferencesError(''); setPreferencesRevision(value => value + 1) }}>Retry</button>
          </p>}
          {!preferences && !preferencesError && <PreferencesSkeleton rows={[5, 4, 2, 7, 3]} />}
          {preferences && (() => {
            const alerts = preferences.notifications
            const schedule = scheduleOf(preferences)
            const masterOff = !alerts.notificationsEnabled
            const savingsOff = masterOff || !alerts.savingsGoalReminder
            return <>
              <section className="account-block">
                <h3>Spending alerts</h3>
                {notificationRow('notificationsEnabled', 'Spending notifications')}
                {notificationRow('approachingLimitAlert', 'Approaching spending limit', masterOff)}
                {notificationRow('overspendingAlert', 'Overspending alert', masterOff)}
                {notificationRow('remainingBalanceReminder', 'Remaining allowance reminder', masterOff)}
                {notificationRow('spendingStreakReminder', 'Spending streak reminder', masterOff)}
              </section>
              <section className="account-block">
                <h3>Daily prompts</h3>
                {notificationRow('dailySpendingReminder', 'Daily spending reminder', masterOff)}
                {scheduleRow('incomeReminder', 'Income reminder', masterOff,
                  { key: 'incomeTime', label: 'Income reminder time' })}
                {scheduleRow('expenseReminder', 'Expense reminder',
                  masterOff || !alerts.dailySpendingReminder,
                  { key: 'expenseTime', label: 'Expense reminder time' })}
                {scheduleRow('financialCheckIn', 'Financial check-in', masterOff,
                  { key: 'checkInTime', label: 'Financial check-in time' })}
              </section>
              <section className="account-block">
                <h3>Summaries</h3>
                {summaryRow('endOfDaySummary', 'End-of-day summary',
                  'endOfDayTime', 'End-of-day summary time', masterOff)}
                {summaryRow('weeklySpendingReport', 'Weekly spending report (Sundays)',
                  'weeklyTime', 'Weekly spending report time', masterOff)}
              </section>
              <section className="account-block">
                <h3>Savings</h3>
                {notificationRow('savingsGoalReminder', 'Savings goal reminder', masterOff)}
                {scheduleRow('savingsContributionReminder', 'Contribution reminder', savingsOff)}
                {scheduleRow('missedContributionAlert', 'Missed contribution alert', savingsOff)}
                {scheduleRow('partialContributionAlert', 'Partial contribution alert', savingsOff)}
                <div className="profile-switch-row">
                  <p className="profile-switch-label">Missed / partial alert time</p>
                  <input className="profile-time-input" type="time" aria-label="Missed / partial alert time"
                    value={schedule.contributionAlertTime}
                    disabled={savingsOff
                      || (!schedule.missedContributionAlert && !schedule.partialContributionAlert)}
                    onChange={event => {
                      const value = event.currentTarget.value
                      if (validTime(value)) setSchedule({ contributionAlertTime: value })
                    }} />
                </div>
                {scheduleRow('savingsMilestones', 'Savings milestones', savingsOff)}
                {scheduleRow('savingsCompletion', 'Savings completion', savingsOff)}
              </section>
              <section className="account-block">
                <h3>Personal reminders</h3>
                {notificationRow('personalRemindersEnabled', 'Personal reminders')}
                {notificationRow('upcomingReminderAlerts', 'Upcoming reminder alerts',
                  !alerts.personalRemindersEnabled)}
                {notificationRow('overdueReminderAlerts', 'Overdue reminder alerts',
                  !alerts.personalRemindersEnabled)}
                <p className="profile-switch-hint">
                  Times use your timezone ({preferences.timezone.replaceAll('_', ' ')}).
                </p>
                {notificationSaving && <p className="profile-switch-hint" role="status">Saving…</p>}
                {notificationError && <p className="auth-error" role="alert">{notificationError}{' '}
                  <button type="button" className="auth-text-action" onClick={retryNotificationSaves}>
                    Retry
                  </button>
                </p>}
              </section>
            </>
          })()}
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
                // Remove this device's push registration while the session
                // still works; never blocks the logout itself.
                await disablePushForLogout(profile.id)
                await accountRequest<void>('/api/auth/logout-all', { method: 'POST' })
                // Also end this browser's cookie session.
                await signOut()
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

function PreferencesSkeleton({ rows = 2 }: { rows?: number | number[] }) {
  const blocks = Array.isArray(rows) ? rows : [rows]
  return (
    <SkeletonSection label="Loading preferences…" className="skeleton-stack">
      {blocks.map((rowCount, block) => (
        <section className="account-block" key={block}>
          <SkeletonBar width="38%" height="1rem" radius=".45rem" />
          {Array.from({ length: rowCount }, (_, row) => (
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

function ProfileTimedSwitchRow({ label, checked, disabled, onChange, time }: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
  time?: { label: string; value: string; disabled?: boolean; onChange: (value: string) => void }
}) {
  return (
    <div className="profile-switch-row">
      <p className="profile-switch-label">{label}</p>
      <div className="profile-timed-controls">
        {time && (
          <input className="profile-time-input" type="time" aria-label={time.label}
            value={time.value} disabled={time.disabled}
            onChange={event => time.onChange(event.currentTarget.value)} />
        )}
        <SwitchToggle label={label} checked={checked} disabled={disabled} onChange={onChange} />
      </div>
    </div>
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
