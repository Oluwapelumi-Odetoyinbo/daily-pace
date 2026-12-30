import { useSyncExternalStore } from 'react'

type Tokens = { accessToken: string; refreshToken: string; expiresIn: number }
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
  constructor(
    readonly status: number,
    readonly retryAfter: string | null,
    readonly fields: Record<string, string[]> = {},
    readonly detail: string | null = null,
  ) {
    super(`Daily Pace API returned HTTP ${status}`)
  }
}

export class SessionRefreshedError extends Error {}

const railwayOrigin = 'https://daily-pace-backend-production.up.railway.app'
const baseUrl = import.meta.env.VITE_API_BASE_URL?.trim() || railwayOrigin
export const liveAuthConfigured = import.meta.env.MODE !== 'demo'

type RequestOptions = { body?: object; token?: string; method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'; image?: boolean; signal?: AbortSignal; parse?: (text: string) => unknown; serialize?: (body: object) => string }
const retryDeadlines = new Map<string, number>()

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  if (!liveAuthConfigured) throw new Error('API requests are disabled in demo mode')
  const { body, token, method = 'POST' } = options
  const retryKey = method + path
  const deadline = retryDeadlines.get(retryKey) ?? 0
  if (deadline > Date.now()) throw new ApiError(429, String(Math.ceil((deadline - Date.now()) / 1000)))
  retryDeadlines.delete(retryKey)
  const origin = new URL(baseUrl)
  if (origin.protocol !== 'https:' || origin.href !== `${origin.origin}/`) {
    throw new Error('VITE_API_BASE_URL must be an HTTPS origin')
  }
  const headers = new Headers({ Accept: options.image ? 'image/png' : 'application/json' })
  const multipart = body instanceof FormData
  if (body && !multipart) headers.set('Content-Type', 'application/json')
  if (token) headers.set('Authorization', `Bearer ${token}`)
  const response = await fetch(`${origin.origin}${path}`, {
    method, headers, body: multipart ? body : body ? (options.serialize ?? JSON.stringify)(body) : undefined,
    cache: 'no-store', redirect: 'error', signal: options.signal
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

let profile: AccountProfile | null = null
let tokens: Tokens | null = null
let generation = 0
let refresh: Promise<Tokens> | null = null
let accessExpiresAt = 0
const listeners = new Set<() => void>()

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
  for (const listener of listeners) listener()
}

export function clearSession() {
  // Involuntary session end (refresh/401 failure, password change, ...):
  // hooks start synchronously so their authenticated requests are issued
  // before the tokens are dropped, but clearing never waits for them.
  if (profile) void runSessionEndHooks(profile).catch(() => {})
  generation += 1
  tokens = null
  refresh = null
  setProfile(null)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

export function useAccount() {
  return useSyncExternalStore(subscribe, () => profile)
}

function refreshOnce(current: Tokens, session: number) {
  if (session !== generation || !tokens) throw new Error('Session ended')
  if (tokens !== current) return Promise.resolve(tokens)
  refresh ??= request<Tokens>('/api/auth/refresh', { body: { refreshToken: current.refreshToken } })
    .then(next => {
      if (session === generation) {
        tokens = next
        accessExpiresAt = Date.now() + next.expiresIn * 1000
      }
      return next
    })
    .catch(error => {
      if (session === generation && !(error instanceof ApiError && error.status === 429)) clearSession()
      throw error
    })
    .finally(() => {
      if (session === generation) refresh = null
    })
  return refresh
}

export async function accountRequest<T>(path: string, options: RequestOptions = { method: 'GET' }) {
  const session = generation
  if (!tokens) throw new Error('Session ended')
  const current = Date.now() >= accessExpiresAt - 5_000 ? await refreshOnce(tokens, session) : tokens
  if (session !== generation) throw new Error('Session ended')
  async function send(token: string) {
    const value = await request<T>(path, { ...options, token })
    if (session !== generation) throw new Error('Session ended')
    return value
  }
  try {
    return await send(current.accessToken)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
    const next = await refreshOnce(current, session)
    if (session !== generation) throw new Error('Session ended')
    if (options.method !== 'GET') throw new SessionRefreshedError()
    try {
      return await send(next.accessToken)
    } catch (retryError) {
      if (session === generation && retryError instanceof ApiError && retryError.status === 401) clearSession()
      throw retryError
    }
  }
}

export async function signIn(email: string, password: string) {
  // Account switch: let hooks (push disable) finish for the previous
  // account before its session is replaced.
  if (profile) await runSessionEndHooks(profile)
  clearSession()
  const session = generation
  try {
    const next = await request<Tokens>('/api/auth/login', { body: { email, password } })
    if (session !== generation) return false
    tokens = next
    accessExpiresAt = Date.now() + next.expiresIn * 1000
    const account = await accountRequest<AccountProfile>('/api/auth/me').catch(() => { throw new Error('Could not load account profile') })
    if (session !== generation) return false
    setProfile(account)
    return true
  } catch (error) {
    if (session === generation) await signOut()
    throw error
  }
}

export async function signOut() {
  const pending = refresh
  const current = tokens
  // Disable account-bound device state (push) while the token still works;
  // bounded and failure-tolerant so logout is never blocked.
  if (profile) await runSessionEndHooks(profile)
  clearSession()
  try {
    const latest = pending ? await pending : current
    if (latest) await request<void>('/api/auth/logout', { body: { refreshToken: latest.refreshToken } })
    return true
  } catch {
    return false
  }
}