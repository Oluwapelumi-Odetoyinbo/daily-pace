import { useSyncExternalStore } from 'react'

export type AccountProfile = {
  id: string
  firstName: string
  lastName: string
  displayName: string
  email: string
  isEmailVerified: boolean
  nickname?: string | null
  profilePictureUrl?: string | null
}

export class ApiError extends Error {
  constructor(readonly status: number, readonly retryAfter: string | null, readonly fields: Record<string, string[]> = {}) {
    super(`Daily Pace API returned HTTP ${status}`)
  }
}

const railwayOrigin = 'https://daily-pace-backend-production.up.railway.app'
const sessionPath = '/api/web-session'
export const liveAuthConfigured = import.meta.env.MODE !== 'demo'

type RequestOptions = { body?: object; method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; image?: boolean; signal?: AbortSignal; parse?: (text: string) => unknown; serialize?: (body: object) => string; expectedStatus?: number }
const retryDeadlines = new Map<string, number>()

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return sendRequest<T>(path, options)
}

async function sendRequest<T>(path: string, options: RequestOptions, csrfToken?: string): Promise<T> {
  if (!liveAuthConfigured) throw new Error('API requests are disabled in demo mode')
  const url = new URL(path, window.location.origin)
  if (!path.startsWith('/api/') || path.includes('\\') || url.origin !== window.location.origin || !url.pathname.startsWith('/api/') || url.hash) {
    throw new Error('Invalid API path')
  }
  const { body, method = 'POST' } = options
  const retryKey = method + path
  const deadline = retryDeadlines.get(retryKey) ?? 0
  if (deadline > Date.now()) throw new ApiError(429, String(Math.ceil((deadline - Date.now()) / 1000)))
  retryDeadlines.delete(retryKey)
  const headers = new Headers({ Accept: options.image ? 'image/png' : 'application/json' })
  const multipart = body instanceof FormData
  if (body && !multipart) headers.set('Content-Type', 'application/json')
  if (csrfToken && method !== 'GET') headers.set('X-CSRF-Token', csrfToken)
  const response = await fetch(url.pathname + url.search, {
    method, headers, body: multipart ? body : body ? (options.serialize ?? JSON.stringify)(body) : undefined,
    credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(15_000)])
      : AbortSignal.timeout(15_000),
  })
  if (!response.ok) {
    const retryAfter = response.headers.get('Retry-After')
    if (response.status === 429 && retryAfter) {
      const deadline = /^\d+$/.test(retryAfter) ? Date.now() + Number(retryAfter) * 1000 : Date.parse(retryAfter)
      if (Number.isFinite(deadline)) retryDeadlines.set(retryKey, deadline)
    }
    const problem = await response.json().catch(() => null)
    const fields: Record<string, string[]> = {}
    if (problem?.errors && typeof problem.errors === 'object') {
      for (const [field, messages] of Object.entries(problem.errors)) {
        if (Array.isArray(messages)) fields[field] = messages.filter(message => typeof message === 'string')
      }
    }
    throw new ApiError(response.status, retryAfter, fields)
  }
  if (options.expectedStatus !== undefined && response.status !== options.expectedStatus) throw new Error('Unexpected API response status')
  if (response.status === 204) return undefined as T
  if (options.image && response.headers.get('Content-Type')?.startsWith('image/png')) return await response.blob() as T
  if (!response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
    throw new Error('Unexpected API response')
  }
  return options.parse ? options.parse(await response.text()) as T : response.json() as Promise<T>
}

type BrowserSession = { profile: AccountProfile; csrfToken: string; expiresAt: number }
type SessionState =
  | { status: 'checking' | 'signed-out' | 'unavailable' | 'forbidden' }
  | { status: 'signed-in'; profile: AccountProfile }

let state: SessionState = { status: liveAuthConfigured ? 'checking' : 'signed-out' }
let current: BrowserSession | undefined
let generation = 0
let restoration: Promise<SessionState> | undefined
let changingSession = false
let remoteChangePending = false
let lastRestored = 0
let expiryTimer: number | undefined
let channel: BroadcastChannel | undefined
const tabSignal = 'daily-pace-session-changed'
const listeners = new Set<() => void>()

function publish(next: SessionState) {
  state = next
  for (const listener of listeners) listener()
}

function invalidateRequests() {
  generation += 1
  restoration = undefined
}

function forgetSession() {
  invalidateRequests()
  window.clearTimeout(expiryTimer)
  current = undefined
  retryDeadlines.clear()
}

function notifyTabs() {
  if (channel) channel.postMessage('changed')
  else {
    try { localStorage.setItem(tabSignal, String(Date.now())) } catch { /* Focus checks still restore the session. */ }
  }
}

export function clearSession() {
  forgetSession()
  publish({ status: 'signed-out' })
  if (liveAuthConfigured) notifyTabs()
}

function normalizeProfile(profile: AccountProfile): AccountProfile {
  const picturePath = '/api/users/me/profile-picture'
  let profilePictureUrl: string | null = null
  if (profile.profilePictureUrl) {
    try {
      const url = new URL(profile.profilePictureUrl, railwayOrigin)
      if ((url.origin === railwayOrigin || url.origin === window.location.origin) && url.pathname === picturePath) {
        profilePictureUrl = picturePath
      }
    } catch { /* An invalid image URL falls back to initials. */ }
  }
  return { ...profile, profilePictureUrl }
}

export function setProfile(profile: AccountProfile) {
  if (!current || state.status !== 'signed-in' || current.profile.id !== profile.id) return
  current.profile = normalizeProfile(profile)
  publish({ status: 'signed-in', profile: current.profile })
}

function parseSession(value: unknown): BrowserSession {
  const data = value as { profile?: AccountProfile; csrfToken?: unknown; expiresAt?: unknown } | null
  const profile = data?.profile
  const expiresAt = typeof data?.expiresAt === 'string' ? Date.parse(data.expiresAt) : NaN
  if (!profile || ![profile.id, profile.email, profile.firstName, profile.lastName, profile.displayName].every(field => typeof field === 'string')
    || !profile.id || typeof profile.isEmailVerified !== 'boolean'
    || (profile.nickname !== null && typeof profile.nickname !== 'string')
    || typeof data?.csrfToken !== 'string' || !data.csrfToken || !Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    throw new Error('Unexpected browser session response')
  }
  return { profile: normalizeProfile(profile), csrfToken: data.csrfToken, expiresAt }
}

function scheduleExpiry(expiresAt: number) {
  window.clearTimeout(expiryTimer)
  expiryTimer = window.setTimeout(() => {
    if (current?.expiresAt !== expiresAt) return
    if (expiresAt > Date.now()) scheduleExpiry(expiresAt)
    else recheckSession()
  }, Math.min(expiresAt - Date.now(), 2_147_483_647))
}

function adoptSession(next: BrowserSession) {
  if (current && (current.profile.id !== next.profile.id || current.expiresAt !== next.expiresAt)) {
    forgetSession()
  }
  current = next
  lastRestored = Date.now()
  scheduleExpiry(next.expiresAt)
  publish({ status: 'signed-in', profile: next.profile })
}

export function restoreSession(blocking = false): Promise<SessionState> {
  if (!liveAuthConfigured || changingSession) return Promise.resolve(state)
  if (blocking && state.status !== 'signed-in') publish({ status: 'checking' })
  if (restoration) return restoration
  const started = generation
  const profileAtStart = current?.profile
  restoration = sendRequest<unknown>(sessionPath, { method: 'GET', expectedStatus: 200 })
    .then(value => {
      if (started === generation) {
        const next = parseSession(value)
        if (current && current.profile.id === next.profile.id && current.expiresAt === next.expiresAt && current.profile !== profileAtStart) {
          next.profile = current.profile
        }
        adoptSession(next)
      }
      return state
    }).catch(failure => {
      if (started !== generation) return state
      if (failure instanceof ApiError && failure.status === 401) {
        forgetSession()
        publish({ status: 'signed-out' })
        lastRestored = Date.now()
      } else if (state.status !== 'signed-in' || !current || current.expiresAt <= Date.now()) {
        forgetSession()
        publish({ status: failure instanceof ApiError && failure.status === 403 ? 'forbidden' : 'unavailable' })
      }
      return state
    }).finally(() => {
      if (started === generation) restoration = undefined
    })
  return restoration
}

function recheckSession() {
  if (changingSession) {
    remoteChangePending = true
    return
  }
  forgetSession()
  publish({ status: 'checking' })
  void restoreSession(true)
}

export function monitorSession() {
  if (!liveAuthConfigured) return
  try {
    channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(tabSignal) : undefined
  } catch { channel = undefined }
  const tabChanged = (event: MessageEvent) => { if (event.data === 'changed') recheckSession() }
  channel?.addEventListener('message', tabChanged)
  const storageChanged = (event: StorageEvent) => { if (event.key === tabSignal && event.newValue) recheckSession() }
  const onFocus = () => {
    if (document.visibilityState !== 'visible') return
    if (current && current.expiresAt <= Date.now()) recheckSession()
    else if (Date.now() - lastRestored >= 15_000) void restoreSession()
  }
  const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) recheckSession() }
  window.addEventListener('storage', storageChanged)
  window.addEventListener('focus', onFocus)
  window.addEventListener('pageshow', onPageShow)
  document.addEventListener('visibilitychange', onFocus)
  void restoreSession()
  return () => {
    channel?.close()
    channel = undefined
    window.removeEventListener('storage', storageChanged)
    window.removeEventListener('focus', onFocus)
    window.removeEventListener('pageshow', onPageShow)
    document.removeEventListener('visibilitychange', onFocus)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useSession() {
  return useSyncExternalStore(subscribe, () => state)
}

export async function accountRequest<T>(path: string, options: RequestOptions = {}) {
  const method = options.method ?? 'GET'
  const session = generation
  if (!current || state.status !== 'signed-in' || changingSession) throw new Error('Session unavailable')
  if (current.expiresAt <= Date.now()) {
    recheckSession()
    throw new Error('Session expired')
  }
  try {
    const value = await sendRequest<T>(path, { ...options, method }, current.csrfToken)
    if (session !== generation) throw new Error('Session changed')
    return value
  } catch (failure) {
    if (session === generation && !options.signal?.aborted && failure instanceof ApiError
      && (failure.status === 401 || (failure.status === 403 && method !== 'GET'))) {
      if (failure.status === 401) publish({ status: 'checking' })
      await restoreSession()
    }
    throw failure
  }
}

function finishSessionChange() {
  changingSession = false
  if (!remoteChangePending) return
  remoteChangePending = false
  recheckSession()
}

export async function signIn(email: string, password: string) {
  if (changingSession) return
  changingSession = true
  invalidateRequests()
  const started = generation
  try {
    const response = await sendRequest<unknown>(sessionPath, { method: 'POST', body: { email, password }, expectedStatus: 200 })
    if (started !== generation) return
    adoptSession(parseSession(response))
    notifyTabs()
  } finally {
    finishSessionChange()
  }
}

export async function signOut() {
  if (changingSession) throw new Error('Another session operation is in progress')
  changingSession = true
  invalidateRequests()
  const started = generation
  try {
    await sendRequest<void>(sessionPath, { method: 'DELETE', expectedStatus: 204 }, current?.csrfToken)
    if (started === generation) clearSession()
  } catch (failure) {
    changingSession = false
    if (failure instanceof ApiError && failure.status === 403) {
      const restored = await restoreSession()
      if (restored.status === 'signed-out') {
        notifyTabs()
        return
      }
    }
    throw failure
  } finally {
    finishSessionChange()
  }
}
