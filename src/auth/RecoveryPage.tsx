import { type FormEvent, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { AuthLayout } from './AuthLayout'
import { startDemoChallenge } from './demoVerification'

export function RecoveryPage({ reset = false }: { reset?: boolean }) {
  const { state } = useLocation()
  const navigate = useNavigate()
  const [error, setError] = useState('')
  if (reset && !state?.recoveryVerified) return <Navigate replace to="/forgot-password" />

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    if (!reset) {
      const email = String(data.get('email')).trim()
      navigate('/verify-reset-code', { state: { ...startDemoChallenge(email), purpose: 'recovery' } })
      return
    }
    if (data.get('password') !== data.get('confirmation')) {
      setError('Your passwords don’t match.')
      form.querySelector<HTMLInputElement>('[name="confirmation"]')?.focus()
      return
    }
    navigate('/login', { replace: true, state: { email: state.email, resetComplete: true } })
  }

  return (
    <AuthLayout title={reset ? 'Create new password' : 'Forgot password?'}
      intro={reset ? 'Choose a new password for your Daily Pace account.' : 'Enter your email to request a reset code if your account is eligible.'}>
      <form className="auth-form" onSubmit={submit} onChange={() => setError('')}>
        {reset ? ['password', 'confirmation'].map((name, index) => (
          <div className="register-field" key={name}>
            <label htmlFor={name}>{index ? 'Confirm password' : 'New password'}</label>
            <div className="auth-field login-field">
              <input id={name} name={name} type="password" minLength={8} autoComplete="new-password" required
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
        <button className="welcome-action welcome-action-primary auth-submit">{reset ? 'Reset password' : 'Send reset code'}</button>
      </form>
      <p className="auth-footer"><Link className="auth-text-action" to="/login">Back to login</Link></p>
      <p className="auth-demo">{reset ? 'Preview only. Your account password will stay the same.' : 'Preview only. The next screen shows a demo code.'}</p>
    </AuthLayout>
  )
}
