import { type FormEvent, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { AuthLayout } from './AuthLayout'
import { startDemoChallenge } from './demoVerification'
import { liveAuthConfigured, request, signOut } from './session'
import { clearResetGrant, failureMessage, resetToken } from './accountFlows'

export function RecoveryPage({ reset = false, verification = false }: { reset?: boolean; verification?: boolean }) {
  const { state } = useLocation()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  if (reset && !state?.recoveryVerified) return <Navigate replace to="/forgot-password" />
  const grant = reset && liveAuthConfigured ? resetToken(state?.email) : undefined
  if (reset && liveAuthConfigured && !grant && !error) return <Navigate replace to="/forgot-password" state={{ email: state?.email, resetExpired: true }} />

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const form = event.currentTarget
    const data = new FormData(form)
    if (!reset) {
      const email = String(data.get('email')).trim()
      setPending(true)
      try {
        clearResetGrant()
        if (liveAuthConfigured) await request(verification ? '/api/auth/resend-verification' : '/api/auth/forgot-password', { body: { email } })
        navigate(verification ? '/verify-email' : '/verify-reset-code', { state: { ...startDemoChallenge(email), purpose: verification ? 'verification' : 'recovery' } })
      } catch (failure) {
        setError(failureMessage(failure))
      } finally {
        setPending(false)
      }
      return
    }
    if (data.get('password') !== data.get('confirmation')) {
      setError('Your passwords don’t match.')
      form.querySelector<HTMLInputElement>('[name="confirmation"]')?.focus()
      return
    }
    setPending(true)
    try {
      if (liveAuthConfigured) {
        const token = resetToken(state.email)
        if (!token) {
          navigate('/forgot-password', { replace: true, state: { email: state.email, resetExpired: true } })
          return
        }
        await request<void>('/api/auth/reset-password', { body: { resetToken: token, newPassword: data.get('password'), confirmPassword: data.get('confirmation') } })
        // End any cookie session in this browser too, so a refresh
        // cannot restore it after the reset. Best-effort, never throws.
        await signOut()
        clearResetGrant()
      }
      navigate('/login', { replace: true, state: { email: state.email, resetComplete: true } })
    } catch (failure) {
      setError(failureMessage(failure, 'The password or reset code is no longer valid. Check the password or request a new code.'))
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthLayout title={reset ? 'Create new password' : verification ? 'Request verification code' : 'Forgot password?'}
      intro={reset ? 'Choose a new password for your Daily Pace account.' : 'Enter the email address for your Daily Pace account.'}>
      <form className="auth-form" onSubmit={submit} onChange={() => setError('')}>
        {state?.resetExpired && <p role="status">Request a fresh code to continue.</p>}
        {reset ? ['password', 'confirmation'].map((name, index) => (
          <div className="register-field" key={name}>
            <label htmlFor={name}>{index ? 'Confirm password' : 'New password'}</label>
            <div className="auth-field login-field">
              <input id={name} name={name} type="password" minLength={8} maxLength={128} autoComplete="new-password" required
                placeholder={index ? 'Repeat new password' : 'At least 8 characters'}
                aria-invalid={Boolean(index && error)} aria-describedby={index && error ? 'reset-error' : undefined} />
            </div>
          </div>
        )) : (
          <div className="register-field">
            <label htmlFor="recovery-email">Email address</label>
            <div className="auth-field login-field"><input id="recovery-email" name="email" type="email" autoComplete="email" required
              defaultValue={state?.email} placeholder="you@example.com" /></div>
          </div>
        )}
        {error && <p id="reset-error" role="alert" className="auth-error">{error}</p>}
        <button className="welcome-action welcome-action-primary auth-submit" disabled={pending}>{reset ? 'Reset password' : verification ? 'Send verification code' : 'Send reset code'}</button>
      </form>
      {reset && error && <p className="auth-footer"><Link className="auth-text-action" to="/forgot-password" state={{ email: state.email }}>Request a new code</Link></p>}
      <p className="auth-footer"><Link className="auth-text-action" to="/login">Back to login</Link></p>
      {!liveAuthConfigured && <p className="auth-demo">{reset ? 'Preview only. Your account password will stay the same.' : 'Preview only. The next screen shows a demo code.'}</p>}
    </AuthLayout>
  )
}
