import { useCallback, useEffect, useRef, useState } from 'react'
import { failureMessage } from '../auth/accountFlows'
import {
  disablePush, enablePush, PushConflictError, PushDeniedError, reconcilePush,
  type PushStatus,
} from './push'

type View = PushStatus | 'checking' | 'error'

const statusCopy: Record<Exclude<View, 'checking' | 'error'>, string> = {
  unsupported: 'Device notifications are not available in this browser. Your in-app notifications still work.',
  'ios-not-installed': 'On iPhone and iPad, add Daily Pace to your Home Screen first (Share → Add to Home Screen), then open the installed app to turn on device notifications.',
  denied: 'Notifications are blocked for Daily Pace in your browser settings. Allow them there, then come back to turn this on.',
  unavailable: 'Device notifications are not available right now. Your in-app notifications still work.',
  disabled: 'Get alerts on this device, even when Daily Pace is closed.',
  enabled: 'On for this device. Alerts arrive even when Daily Pace is closed.',
}

/**
 * "Device notifications" block in Notification Settings (Batch 7 Phase 4).
 * Enabling is per device and only ever from the button tap; success is
 * shown only after the backend registration returns a device id.
 */
export function DeviceNotifications({ accountId }: { accountId: string }) {
  const [view, setView] = useState<View>('checking')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const reconcile = useCallback(async () => {
    try {
      const status = await reconcilePush(accountId)
      if (mounted.current) { setView(status); setError('') }
    } catch (failure) {
      if (mounted.current) {
        setView('error')
        setError(failureMessage(failure, 'Device notification status could not be checked.'))
      }
    }
  }, [accountId])

  useEffect(() => { void reconcile() }, [reconcile])

  // Reflect permission changes made in browser settings while this is open.
  useEffect(() => {
    let permission: PermissionStatus | null = null
    const onChange = () => { void reconcile() }
    navigator.permissions?.query({ name: 'notifications' }).then(result => {
      permission = result
      result.addEventListener('change', onChange)
    }).catch(() => {})
    return () => permission?.removeEventListener('change', onChange)
  }, [reconcile])

  async function enable() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const status = await enablePush(accountId)
      if (!mounted.current) return
      setView(status)
      if (status === 'enabled') setMessage('Device notifications are on for this device.')
    } catch (failure) {
      if (!mounted.current) return
      if (failure instanceof PushDeniedError) setView('denied')
      else if (failure instanceof PushConflictError) {
        setView('disabled')
        setError('This device registration was out of date and has been cleared. Tap Enable to try again.')
      } else {
        setError(failureMessage(failure, 'Device notifications could not be turned on.'))
        void reconcile()
      }
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  async function disable() {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await disablePush(accountId)
      if (!mounted.current) return
      setView('disabled')
      setMessage('Device notifications are off for this device.')
    } catch (failure) {
      if (mounted.current) {
        setError(failureMessage(failure, 'Device notifications could not be turned off.'))
        void reconcile()
      }
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  return (
    <section className="account-block" aria-labelledby="device-notifications">
      <h3 id="device-notifications">Device notifications</h3>
      {view === 'checking' && <p className="profile-switch-hint" role="status">Checking this device…</p>}
      {view !== 'checking' && view !== 'error' && (
        <p className="profile-switch-hint">{statusCopy[view]}</p>
      )}
      {message && <p className="profile-switch-hint" role="status">{message}</p>}
      {error && <p className="auth-error" role="alert">{error}</p>}
      <div className="device-notification-actions">
        {view === 'disabled' && (
          <button type="button" className="welcome-action welcome-action-primary"
            disabled={busy} onClick={() => void enable()}>
            {busy ? 'Turning on…' : 'Enable on this device'}
          </button>
        )}
        {view === 'enabled' && (
          <button type="button" className="profile-logout"
            disabled={busy} onClick={() => void disable()}>
            {busy ? 'Turning off…' : 'Disable on this device'}
          </button>
        )}
        {view === 'error' && (
          <button type="button" className="profile-logout" disabled={busy}
            onClick={() => { setView('checking'); void reconcile() }}>
            Check again
          </button>
        )}
      </div>
    </section>
  )
}
