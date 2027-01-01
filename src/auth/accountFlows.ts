import { ApiError, SessionRefreshedError } from './session'

let grant: { email: string; token: string; expiresAt: number } | undefined

export function storeResetGrant(email: string, token: string, expiresIn: number) {
  grant = { email, token, expiresAt: Date.now() + expiresIn * 1000 }
}

export function resetToken(email?: string) {
  return grant && grant.email === email && grant.expiresAt > Date.now() ? grant.token : undefined
}

export function clearResetGrant() { grant = undefined }

export function failureMessage(error: unknown, invalid = 'Check the details and try again.', conflict = 'That change conflicts with existing data.') {
  if (error instanceof SessionRefreshedError) return 'Your session was refreshed. Submit again.'
  if (error instanceof ApiError) {
    if (error.status === 400) {
      const fields = Object.values(error.fields).flat().filter(message => typeof message === 'string')
      return fields.join(' ') || error.detail || invalid
    }
    if (error.status === 403) return 'This address isn’t allowed to sign in. Open dailypace.com.ng and try again.'
    if (error.status === 409) return conflict
    if (error.status === 429) return 'Too many attempts. Wait before trying again.'
    if (error.status === 413) return 'That image exceeds the upload limits.'
    if (error.status === 415) return 'Choose a static JPEG, PNG, or WebP image.'
  }
  return 'Daily Pace couldn’t complete that request. Try again shortly.'
}
