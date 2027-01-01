import { Eye, EyeOff } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { AuthHeader } from './AuthLayout'
import { ApiError, liveAuthConfigured, signIn } from './session'
import './login.css'

export function LoginPage() {
  const { state } = useLocation()
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const initialEmail = typeof state?.email === 'string' ? state.email : undefined

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    if (!liveAuthConfigured) {
      navigate('/demo/dashboard', { replace: true })
      return
    }
    const data = new FormData(event.currentTarget)
    setSubmitting(true)
    setError('')
    try {
      if (await signIn(String(data.get('email') ?? '').trim(), String(data.get('password') ?? ''))) {
        const returnTo = typeof state?.returnTo === 'string' && state.returnTo.startsWith('/') && !state.returnTo.startsWith('//')
          ? state.returnTo : '/dashboard'
        navigate(returnTo, { replace: true })
      }
    } catch (failure) {
      if (failure instanceof ApiError && [400, 401].includes(failure.status)) {
        setError(failure.status === 400
          ? Object.values(failure.fields).flat().join(' ') || 'Check your email and password and try again.'
          : 'Couldn’t sign in. Check your email and password.')
      } else if (failure instanceof ApiError && failure.status === 403) {
        setError('Sign-in isn’t allowed from this address. Open dailypace.com.ng and log in there.')
      } else if (failure instanceof ApiError && failure.status === 429) {
        setError('Too many sign-in attempts. Wait before trying again.')
      } else {
        setError('Couldn’t reach your account right now. Try again shortly.')
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="login-page">
      <div className="login-shell">
        <header className="login-header">
          <AuthHeader />
          <h1 className="login-title">Welcome back</h1>
          <p>Log in to keep your daily money rhythm going.</p>
        </header>

        <section className="login-panel" aria-label="Log in">
          <form className="login-form" noValidate onSubmit={submit}>
            <div className="register-field">
              <label htmlFor="login-email">Email address</label>
              <div className="auth-field login-field">
                <input
                  id="login-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  autoCapitalize="none"
                  placeholder="you@example.com"
                  defaultValue={initialEmail}
                  required={liveAuthConfigured}
                  maxLength={254}
                />
              </div>
            </div>

            <div className="register-field">
              <label htmlFor="login-password">Password</label>
              <div className="auth-field login-field">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  required={liveAuthConfigured}
                  maxLength={128}
                />
                <button
                  type="button"
                  className="auth-visibility"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword(current => !current)}
                >
                  {showPassword ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                </button>
              </div>
            </div>

            <Link className="auth-text-action login-recovery" to="/forgot-password">Forgot password?</Link>
            <button className="welcome-action welcome-action-primary auth-submit" type="submit" disabled={submitting}>{submitting ? 'Logging in…' : 'Log in'}</button>
            {error && <p className="auth-error" role="alert">{error}</p>}
            {state?.localSignOut && <p className="login-feedback" role="status">Signed out on this browser. Server sign-out could not be confirmed.</p>}
            <div role="status">{state?.verified && <p className="login-feedback">Email verified. Log in to access your dashboard.</p>}
            {state?.resetComplete && <p className="login-feedback">{liveAuthConfigured ? 'Password updated. Log in with your new password.' : 'Demo password reset complete.'}</p>}</div>
          </form>

          <p className="login-footer">New to Daily Pace? <Link className="auth-text-action" to="/register">Create an account</Link></p>
          {liveAuthConfigured && <p className="mt-3 text-center text-sm"><Link className="auth-text-action" to="/request-verification" state={{ email: initialEmail }}>Need a verification code?</Link></p>}
        </section>
      </div>
    </main>
  )
}
