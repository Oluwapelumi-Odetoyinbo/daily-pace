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

type WebSession = { profile: AccountProfile; csrfToken: string; expiresAt: string }

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly retryAfter: string | null,
    readonly fields: Record<string, string[]> = {},
    readonly detail: string | null = null,
  ) {
    super(`Daily Pace API returned HTTP ${status}`)
  }
}

/**
 * Kept for compatibility with existing error copy. Cookie sessions have no
 * client-side refresh step, so nothing throws this any more.
 */
export class SessionRefreshedError extends Error {}

// Same-origin by default: production serves /api/* through the Vercel
// rewrite to api.dailypace.com.ng, and Vite dev proxies /api the same way,
// so the HttpOnly session cookie is first-party. VITE_API_BASE_URL may
// still point at an explicit HTTPS API origin (cross-site cookie; the
// backend must then allow credentialed CORS for this origin).
const apiBaseOverride = import.meta.env.VITE_API_BASE_URL?.trim() || ''
export const liveAuthConfigured = import.meta.env.MODE !== 'demo'

type RequestOptions = { body?: object; method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; image?: boolean; signal?: AbortSignal; parse?: (text: string) => unknown; serialize?: (body: object) => string }
const retryDeadlines = new Map<string, number>()

// Session state. The session cookie itself is HttpOnly and never visible
// to JavaScript; only the profile and the session-bound CSRF token are
// held, in memory only — nothing auth-related is persisted in web storage.
let profile: AccountProfile | null = null
let csrfToken: string | null = null
let generation = 0
export type SessionStatus = 'initializing' | 'ready' | 'error'
let sessionStatus: SessionStatus = liveAuthConfigured ? 'initializing' : 'ready'
let restorePromise: Promise<void> | null = null
const listeners = new Set<() => void>()

function notify() {
  for (const listener of listeners) listener()
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!liveAuthConfigured) throw new Error('API requests are disabled in demo mode')
  const { body, method = 'POST' } = options
  const retryKey = method + path
  const deadline = retryDeadlines.get(retryKey) ?? 0
  if (deadline > Date.now()) throw new ApiError(429, String(Math.ceil((deadline - Date.now()) / 1000)))
  retryDeadlines.delete(retryKey)
  let url = path
  if (apiBaseOverride) {
    const origin = new URL(apiBaseOverride)
    if (origin.protocol !== 'https:' || origin.href !== `${origin.origin}/`) {
      throw new Error('VITE_API_BASE_URL must be an HTTPS origin')
    }
    url = `${origin.origin}${path}`
  }
  const headers = new Headers({ Accept: options.image ? 'image/png' : 'application/json' })
  const multipart = body instanceof FormData
  if (body && !multipart) headers.set('Content-Type', 'application/json')
  // CSRF on every write, including empty-body POST/PUT/DELETE (mark-read,
  // logout-all, ...). No Authorization header is ever sent.
  if (method !== 'GET' && csrfToken) headers.set('X-CSRF-Token', csrfToken)
  // Manual timeout: AbortSignal.timeout/any are missing in older Safari,
  // where they threw before the request was even sent (login failed there
  // while working in Chrome).
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), 15_000)
  const forwardAbort = () => controller.abort()
  if (options.signal?.aborted) controller.abort()
  else options.signal?.addEventListener('abort', forwardAbort, { once: true })
  let response: Response
  try {
    response = await fetch(url, {
      method, headers, body: multipart ? body : body ? (options.serialize ?? JSON.stringify)(body) : undefined,
      credentials: apiBaseOverride ? 'include' : 'same-origin',
      cache: 'no-store', redirect: 'error', signal: controller.signal,
    })
  } finally {
    window.clearTimeout(timer)
    options.signal?.removeEventListener('abort', forwardAbort)
  }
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
    // Some endpoints return a plain message (JSON string or ProblemDetails
    // detail) instead of field errors; keep it for display.
    const detail = typeof problem === 'string' && problem.trim()
      ? problem.trim()
      : typeof problem?.detail === 'string' && problem.detail.trim()
        ? problem.detail.trim()
        : null
    throw new ApiError(response.status, retryAfter, fields, detail)
  }
  if (response.status === 204) return undefined as T
  if (options.image && response.headers.get('Content-Type')?.startsWith('image/png')) return await response.blob() as T
  if (!response.headers.get('Content-Type')?.toLowerCase().includes('application/json')) {
    throw new Error('Unexpected API response')
  }
  return options.parse ? options.parse(await response.text()) as T : response.json() as Promise<T>
}

// Session-end hooks (e.g. disabling this device's push subscription for the
// account) run before the session is torn down where possible. They are
// best-effort: sign-out waits only briefly and never blocks on failure.
type SessionEndHook = (account: AccountProfile) => Promise<void>
const sessionEndHooks = new Set<SessionEndHook>()

export function registerSessionEndHook(hook: SessionEndHook) {
  sessionEndHooks.add(hook)
  return () => { sessionEndHooks.delete(hook) }
}

async function runSessionEndHooks(account: AccountProfile) {
  if (!sessionEndHooks.size) return
  const hooks = Promise.allSettled([...sessionEndHooks].map(hook => hook(account)))
  await Promise.race([
    hooks,
    new Promise(resolve => { setTimeout(resolve, 5_000) }),
  ])
}

export function setProfile(value: AccountProfile | null) {
  profile = value
  notify()
}

function clearLocalSession() {
  generation += 1
  csrfToken = null
  sessionStatus = 'ready'
  profile = null
  notify()
}

export function clearSession() {
  // Involuntary session end (401, password change, ...): hooks start
  // synchronously, but clearing never waits for them. The cookie is
  // server-owned; only the in-memory profile/CSRF are dropped here.
  if (profile) void runSessionEndHooks(profile).catch(() => {})
  clearLocalSession()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useAccount() {
  return useSyncExternalStore(subscribe, () => profile)
}

export function useSessionStatus(): SessionStatus {
  return useSyncExternalStore(subscribe, () => sessionStatus)
}

function applyWebSession(session: WebSession) {
  if (!session?.profile || typeof session.csrfToken !== 'string' || !session.csrfToken) {
    throw new Error('Unexpected session response')
  }
  csrfToken = session.csrfToken
  profile = session.profile
  sessionStatus = 'ready'
  notify()
}

/**
 * Restore the cookie session on startup. Idempotent and coalesced:
 * concurrent calls share one request, and once ready it does not refetch.
 * 401 means signed out (ready, no profile). Network/5xx leaves status
 * 'error' so callers can offer retry — calling again retries. Never
 * rejects; the status carries the outcome.
 */
export function restoreSession(): Promise<void> {
  if (!liveAuthConfigured) {
    sessionStatus = 'ready'
    return Promise.resolve()
  }
  if (restorePromise) return restorePromise
  if (sessionStatus === 'ready') return Promise.resolve()
  const session = generation
  sessionStatus = 'initializing'
  notify()
  restorePromise = (async () => {
    try {
      const restored = await request<WebSession>('/api/web-session', { method: 'GET' })
      if (session !== generation) return
      applyWebSession(restored)
    } catch (error) {
      if (session !== generation) return
      if (error instanceof ApiError && error.status === 401) {
        csrfToken = null
        profile = null
        sessionStatus = 'ready'
      } else {
        sessionStatus = 'error'
      }
      notify()
    } finally {
      restorePromise = null
    }
  })()
  return restorePromise
}

export async function accountRequest<T>(path: string, options: RequestOptions = { method: 'GET' }) {
  const session = generation
  if (!profile) throw new Error('Session ended')
  try {
    const value = await request<T>(path, options)
    if (session !== generation) throw new Error('Session ended')
    return value
  } catch (error) {
    if (session === generation && error instanceof ApiError && error.status === 401) clearSession()
    throw error
  }
}

export async function signIn(email: string, password: string) {
  // Account switch: let hooks (push disable) finish for the previous
  // account before its session is replaced.
  if (profile) await runSessionEndHooks(profile)
  clearSession()
  const session = generation
  try {
    const created = await request<WebSession>('/api/web-session', { body: { email, password } })
    if (session !== generation) return false
    applyWebSession(created)
    return true
  } catch (error) {
    if (session === generation) {
      csrfToken = null
      profile = null
      sessionStatus = 'ready'
      notify()
    }
    throw error
  }
}

export async function signOut() {
  // Disable account-bound device state (push) while the cookie session
  // still works; bounded and failure-tolerant so logout is never blocked.
  if (profile) await runSessionEndHooks(profile)
  let confirmed = true
  try {
    if (liveAuthConfigured) await request<void>('/api/web-session', { method: 'DELETE' })
  } catch {
    confirmed = false
  }
  // Hooks already ran above; don't run them twice.
  clearLocalSession()
  return confirmed
}
