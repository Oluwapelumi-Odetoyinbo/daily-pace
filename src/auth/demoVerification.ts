export const demoCode = '012345'
export const resendDelay = 60_000
export const codeLifetime = 600_000

export function startDemoChallenge(email: string) {
  const now = Date.now()
  return { email, resendAt: now + resendDelay, expiresAt: now + codeLifetime }
}

export type DemoChallenge = ReturnType<typeof startDemoChallenge>

export function isDemoChallenge(value: unknown): value is DemoChallenge {
  return typeof value === 'object' && value !== null &&
    'email' in value && typeof value.email === 'string' &&
    'resendAt' in value && typeof value.resendAt === 'number' &&
    'expiresAt' in value && typeof value.expiresAt === 'number'
}
