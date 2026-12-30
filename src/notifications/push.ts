import {
  accountRequest, ApiError, liveAuthConfigured, registerSessionEndHook, SessionRefreshedError,
} from '../auth/session'

/**
 * Batch 7 Phase 4 — Web Push + PWA device registration.
 *
 * The backend owns generation, queueing and delivery; this module only
 * manages this browser's subscription for the signed-in account:
 * permission (user gesture only), subscribe, register with the backend,
 * reconcile on login/settings open, and disable on opt-out, logout and
 * account switch. The inbox works fully without push; every failure here
 * leaves it untouched.
 *
 * The server device id is stored per account in localStorage together with
 * a hash of the subscription endpoint (never the endpoint or keys, which
 * are sensitive and are not logged). A subscription is never silently
 * transferred between accounts on a shared browser: if the stored id
 * belongs to a different account, only an explicit "Enable on this device"
 * tap replaces it.
 */

export type PushStatus =
  | 'unsupported'        // no SW/PushManager/Notification, or dev build
  | 'ios-not-installed'  // iPhone/iPad browser tab; needs Home Screen app
  | 'denied'             // notification permission blocked in the browser
  | 'unavailable'        // backend push not configured (503)
  | 'disabled'           // available, not enabled on this device
  | 'enabled'            // subscribed and registered with the backend

export class PushUnavailableError extends Error {}
export class PushDeniedError extends Error {}
export class PushConflictError extends Error {}

const deviceKeyPrefix = 'daily-pace-push-device:'
const pendingKey = 'daily-pace-push-pending'

type StoredDevice = { id: string; endpointHash: string }

function readStoredDevice(accountId: string): StoredDevice | null {
  try {
    const raw = localStorage.getItem(deviceKeyPrefix + accountId)
    if (!raw) return null
    const value = JSON.parse(raw) as Partial<StoredDevice>
    return typeof value.id === 'string' && value.id
      ? { id: value.id, endpointHash: typeof value.endpointHash === 'string' ? value.endpointHash : '' }
      : null
  } catch {
    return null
  }
}

function storeDevice(accountId: string, device: StoredDevice | null) {
  try {
    if (device) localStorage.setItem(deviceKeyPrefix + accountId, JSON.stringify(device))
    else localStorage.removeItem(deviceKeyPrefix + accountId)
  } catch {
    // Storage unavailable: registration still works for this visit, and a
    // later reconcile reposts the subscription to recover the id.
  }
}

/** Account ids (other than this one) with a stored device id in this browser. */
function otherStoredAccounts(accountId: string): string[] {
  const others: string[] = []
  try {
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (key?.startsWith(deviceKeyPrefix) && key !== deviceKeyPrefix + accountId) {
        others.push(key.slice(deviceKeyPrefix.length))
      }
    }
  } catch {
    // Ignore: treated as no other account.
  }
  return others
}

export function markPushReregistrationPending() {
  try { localStorage.setItem(pendingKey, '1') } catch { /* best effort */ }
}

function clearPushReregistrationPending() {
  try { localStorage.removeItem(pendingKey) } catch { /* best effort */ }
}

async function endpointHash(endpoint: string): Promise<string> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(endpoint))
    return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('')
  } catch {
    return ''
  }
}

export function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

export function isStandaloneApp() {
  return window.matchMedia('(display-mode: standalone)').matches
    || (navigator as { standalone?: boolean }).standalone === true
}

export function pushSupport(): 'supported' | 'unsupported' | 'ios-not-installed' {
  // The service worker is registered only in production builds, so device
  // notifications are unavailable on the dev server by design.
  if (!import.meta.env.PROD || !liveAuthConfigured) return 'unsupported'
  if (isIosDevice() && !isStandaloneApp()) return 'ios-not-installed'
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return 'unsupported'
  }
  return 'supported'
}

let registrationPromise: Promise<ServiceWorkerRegistration> | null = null

export function ensureServiceWorker(): Promise<ServiceWorkerRegistration> {
  registrationPromise ??= (async () => {
    const registration = await navigator.serviceWorker.register('/sw.js', { scope: '/' })
    if (!registration.active) {
      // Wait for the first worker to activate so subscribe() has a worker.
      await new Promise<void>(resolve => {
        const worker = registration.installing ?? registration.waiting
        if (!worker) { resolve(); return }
        const timer = setTimeout(resolve, 10_000)
        worker.addEventListener('statechange', () => {
          if (worker.state === 'activated' || worker.state === 'redundant') {
            clearTimeout(timer)
            resolve()
          }
        })
      })
    }
    return registration
  })().catch(error => {
    registrationPromise = null
    throw error
  })
  return registrationPromise
}

function urlBase64ToUint8Array(value: string): Uint8Array {
  const padding = '='.repeat((4 - value.length % 4) % 4)
  const base64 = (value + padding).replaceAll('-', '+').replaceAll('_', '/')
  const raw = atob(base64)
  return Uint8Array.from(raw, character => character.charCodeAt(0))
}

let cachedPublicKey: string | null = null

async function fetchPublicKey(): Promise<string> {
  try {
    const result = await accountRequest<{ publicKey?: unknown }>('/api/push/public-key')
    if (typeof result.publicKey !== 'string' || !result.publicKey) throw new PushUnavailableError()
    const bytes = urlBase64ToUint8Array(result.publicKey)
    // VAPID application server keys are uncompressed P-256 points.
    if (bytes.length !== 65 || bytes[0] !== 0x04) throw new PushUnavailableError()
    cachedPublicKey = result.publicKey
    return result.publicKey
  } catch (error) {
    if (error instanceof ApiError && error.status === 503) throw new PushUnavailableError()
    throw error
  }
}

function keyMatches(subscription: PushSubscription, publicKey: string): boolean {
  const existing = subscription.options.applicationServerKey
  if (!existing) return true // Browser did not expose it; server validates.
  const current = urlBase64ToUint8Array(publicKey)
  const bytes = new Uint8Array(existing)
  return bytes.length === current.length && bytes.every((byte, index) => byte === current[index])
}

async function postSubscription(subscription: PushSubscription): Promise<string> {
  const send = () => accountRequest<{ id?: unknown }>('/api/push/subscriptions', {
    method: 'POST',
    body: subscription.toJSON() as object,
  })
  let result: { id?: unknown }
  try {
    result = await send()
  } catch (error) {
    // A 401 refreshed the session; the write was not replayed, so retry once.
    if (error instanceof SessionRefreshedError) result = await send()
    else if (error instanceof ApiError && error.status === 503) throw new PushUnavailableError()
    else if (error instanceof ApiError && error.status === 409) throw new PushConflictError()
    else throw error
  }
  if (typeof result.id !== 'string' || !result.id) throw new Error('Push registration failed')
  return result.id
}

async function deleteServerDevice(id: string) {
  // 204 even when the id is missing or belongs to another account.
  await accountRequest<void>(`/api/push/subscriptions/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

async function clearDisplayedNotifications() {
  try {
    const registration = await navigator.serviceWorker.getRegistration('/')
    const notifications = await registration?.getNotifications()
    notifications?.forEach(notification => notification.close())
  } catch {
    // Best effort only.
  }
}

// Serialize push operations per account so login preparation, the settings
// screen and logout cannot race each other.
const operationQueues = new Map<string, Promise<unknown>>()

function withPushLock<T>(accountId: string, operation: () => Promise<T>): Promise<T> {
  const previous = operationQueues.get(accountId) ?? Promise.resolve()
  const run = previous.then(operation, operation)
  operationQueues.set(accountId, run.catch(() => {}))
  return run
}

/**
 * Bring this browser's subscription and the backend registration in line
 * for the account, without ever prompting. Returns the resulting status.
 */
async function reconcile(accountId: string): Promise<PushStatus> {
  const support = pushSupport()
  if (support !== 'supported') return support
  const registration = await ensureServiceWorker()
  const subscription = await registration.pushManager.getSubscription()
  const stored = readStoredDevice(accountId)

  if (Notification.permission === 'denied') {
    // Permission was revoked in the browser: drop the registration too.
    if (subscription) {
      if (stored) await deleteServerDevice(stored.id).catch(() => {})
      await subscription.unsubscribe().catch(() => false)
      storeDevice(accountId, null)
    }
    return 'denied'
  }

  const publicKey = await fetchPublicKey()

  if (!subscription) {
    if (stored) storeDevice(accountId, null) // Stale id, nothing subscribed.
    return 'disabled'
  }
  if (Notification.permission !== 'granted') return 'disabled'

  if (!keyMatches(subscription, publicKey)) {
    // VAPID key rotated: remove the old registration and require a fresh
    // opt-in rather than silently resubscribing.
    if (stored) await deleteServerDevice(stored.id).catch(() => {})
    await subscription.unsubscribe().catch(() => false)
    storeDevice(accountId, null)
    return 'disabled'
  }

  if (!stored && otherStoredAccounts(accountId).length) {
    // This browser's subscription belongs to another account. Never
    // transfer it silently; explicit enable replaces it.
    return 'disabled'
  }

  const hash = await endpointHash(subscription.endpoint)
  if (stored && stored.endpointHash && hash && stored.endpointHash !== hash) {
    // Endpoint was replaced (e.g. pushsubscriptionchange): remove the old
    // device row before registering the new endpoint.
    await deleteServerDevice(stored.id).catch(() => {})
  }
  // Reposting an unchanged subscription returns 200 with the same id, so
  // this also recovers a lost stored id.
  const id = await postSubscription(subscription)
  storeDevice(accountId, { id, endpointHash: hash })
  clearPushReregistrationPending()
  return 'enabled'
}

export function reconcilePush(accountId: string): Promise<PushStatus> {
  return withPushLock(accountId, async () => {
    try {
      return await reconcile(accountId)
    } catch (error) {
      if (error instanceof PushUnavailableError) return 'unavailable'
      throw error
    }
  })
}

/**
 * After login: register the service worker, fetch the VAPID key and
 * reconcile an existing subscription. Never prompts; failures are quiet
 * because the inbox must keep working without push.
 */
export function preparePush(accountId: string): void {
  if (pushSupport() !== 'supported') return
  void reconcilePush(accountId).catch(() => {})
}

async function enable(accountId: string): Promise<PushStatus> {
  const support = pushSupport()
  if (support !== 'supported') return support
  // Permission first, synchronously in the tap's call chain: some browsers
  // only honour the prompt from a direct user gesture.
  const permission = await Notification.requestPermission()
  if (permission === 'denied') throw new PushDeniedError()
  if (permission !== 'granted') return 'disabled'

  const registration = await ensureServiceWorker()
  const publicKey = cachedPublicKey ?? await fetchPublicKey()
  const stored = readStoredDevice(accountId)
  let subscription = await registration.pushManager.getSubscription()
  let created = false

  if (subscription && !keyMatches(subscription, publicKey)) {
    if (stored) await deleteServerDevice(stored.id).catch(() => {})
    await subscription.unsubscribe().catch(() => false)
    storeDevice(accountId, null)
    subscription = null
  }
  if (subscription && !stored && otherStoredAccounts(accountId).length) {
    // Explicit opt-in on a shared browser: replace the previous account's
    // subscription. Its server row cannot be deleted without that
    // account's token and expires on its own; forget its stored id.
    await subscription.unsubscribe().catch(() => false)
    otherStoredAccounts(accountId).forEach(other => storeDevice(other, null))
    subscription = null
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
    })
    created = true
  }

  try {
    const hash = await endpointHash(subscription.endpoint)
    if (stored && stored.endpointHash && hash && stored.endpointHash !== hash) {
      await deleteServerDevice(stored.id).catch(() => {})
    }
    const id = await postSubscription(subscription)
    storeDevice(accountId, { id, endpointHash: hash })
    clearPushReregistrationPending()
    return 'enabled'
  } catch (error) {
    if (error instanceof PushConflictError) {
      // Stale device conflict: drop the subscription and ask for a fresh
      // opt-in tap instead of looping.
      await subscription.unsubscribe().catch(() => false)
      storeDevice(accountId, null)
    } else if (created) {
      // Do not leave an unregistered subscription behind.
      await subscription.unsubscribe().catch(() => false)
    }
    throw error
  }
}

export function enablePush(accountId: string): Promise<PushStatus> {
  return withPushLock(accountId, async () => {
    try {
      return await enable(accountId)
    } catch (error) {
      if (error instanceof PushUnavailableError) return 'unavailable'
      throw error
    }
  })
}

async function disable(accountId: string): Promise<void> {
  const stored = readStoredDevice(accountId)
  let subscription: PushSubscription | null = null
  if ('serviceWorker' in navigator) {
    const registration = await navigator.serviceWorker.getRegistration('/').catch(() => undefined)
    subscription = await registration?.pushManager.getSubscription().catch(() => null) ?? null
  }
  // Only unsubscribe a subscription that is this account's (or unclaimed);
  // on a shared browser another account's device stays untouched.
  const ours = Boolean(stored) || !otherStoredAccounts(accountId).length
  if (stored) await deleteServerDevice(stored.id).catch(() => {})
  if (subscription && ours) await subscription.unsubscribe().catch(() => false)
  storeDevice(accountId, null)
  await clearDisplayedNotifications()
}

export function disablePush(accountId: string): Promise<void> {
  return withPushLock(accountId, () => disable(accountId))
}

/**
 * Logout / account switch / session end: remove this account's device
 * registration and subscription before the session goes away. Bounded and
 * failure-tolerant — local unsubscribe and clearing displayed
 * notifications happen even if the server delete fails, and logout is
 * never blocked. A failed server delete is reconciled only under the
 * original account (its stored id is cleared here, so nothing transfers).
 */
export function disablePushForLogout(accountId: string): Promise<void> {
  return Promise.race([
    disablePush(accountId).catch(() => {}),
    new Promise<void>(resolve => { setTimeout(resolve, 5_000) }),
  ])
}

// Registered on module load; DashboardPage and AccountSettings import this
// module, so the hook is in place before any logout path is reachable.
registerSessionEndHook(account => disablePushForLogout(account.id))
