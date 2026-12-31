import { REGEXP_ONLY_DIGITS } from 'input-otp'
import { Check, CircleAlert, Clock3 } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import emailIllustration from '../assets/email-verification-transparent.png'
import pendingEmailIllustration from '../assets/email-verification-pending.png'
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from '../components/ui/input-otp'
import { AuthLayout } from './AuthLayout'
import { demoCode, isDemoChallenge, startDemoChallenge } from './demoVerification'
import { liveAuthConfigured, request } from './session'
import { failureMessage, storeResetGrant } from './accountFlows'

export function VerifyEmailPage({ recovery = false }: { recovery?: boolean }) {
  const { state } = useLocation()
  const navigate = useNavigate()
  const [code, setCode] = useState('')
  const [now, setNow] = useState(Date.now)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [verified, setVerified] = useState(false)
  const otp = useRef<HTMLInputElement>(null)
  const busy = useRef(false)
  const [pending, setPending] = useState(false)
  const challenge = isDemoChallenge(state) ? state : null
  const expired = challenge !== null && now >= challenge.expiresAt

  useEffect(() => {
    if (!verified) return
    const timer = window.setTimeout(() => {
      navigate('/login', { replace: true, state: { email: challenge?.email, verified: true } })
    }, 2500)
    return () => window.clearTimeout(timer)
  }, [verified, challenge?.email, navigate])

  useEffect(() => {
    if (verified) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [verified])

  useEffect(() => {
    if (!verified && !expired && window.matchMedia('(pointer: fine)').matches) {
      const frame = requestAnimationFrame(() => otp.current?.focus({ preventScroll: true }))
      return () => cancelAnimationFrame(frame)
    }
  }, [challenge?.expiresAt, expired, verified])

  if (!challenge || (recovery && state?.purpose !== "recovery")) return <Navigate to={recovery ? "/forgot-password" : "/register"} replace />

  const { email, expiresAt, resendAt } = challenge
  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000))
  const remaining = Math.max(0, Math.ceil((expiresAt - now) / 1000))
  const countdown = `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`

  async function checkCode(value: string) {
    if (busy.current) return
    if (Date.now() >= expiresAt) {
      setNow(Date.now())
      return
    }
    busy.current = true
    setPending(true)
    try {
      if (liveAuthConfigured && recovery) {
        const grant = await request<{ resetToken: string; expiresIn: number }>('/api/auth/verify-reset-code', { body: { email, code: value } })
        storeResetGrant(email, grant.resetToken, grant.expiresIn)
      } else if (liveAuthConfigured) {
        await request<void>('/api/auth/verify-email', { body: { email, code: value } })
      } else if (value !== demoCode) {
        setError('That code doesn’t match. Try again.')
        return
      }
      if (recovery) navigate("/reset-password", { replace: true, state: { email, recoveryVerified: true } })
      else setVerified(true)
    } catch (failure) {
      setError(failureMessage(failure, 'That code is invalid or expired. Try again or request a new code.'))
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (expired) resend()
    else if (code.length === 6) checkCode(code)
  }

  async function resend() {
    if (busy.current || Date.now() < resendAt) return
    busy.current = true
    setPending(true)
    try {
      if (liveAuthConfigured) await request(recovery ? '/api/auth/forgot-password' : '/api/auth/resend-verification', { body: { email } })
      setNotice(liveAuthConfigured ? 'If the account is eligible, an email may be sent.' : 'A new demo code is ready.')
    setCode('')
    setError('')
    setNow(Date.now())
    navigate(recovery ? '/verify-reset-code' : '/verify-email', { replace: true, state: { ...state, ...startDemoChallenge(email) } })
    } catch (failure) {
      setError(failureMessage(failure))
    } finally {
      busy.current = false
      setPending(false)
    }
  }

  if (verified) {
    return (
      <AuthLayout
        layout="success"
        title="Welcome to Daily Pace"
        intro="Email verified — you’re all set. Taking you to log in…"
        artwork={<img className="auth-email-illustration auth-email-illustration-success" src={emailIllustration} width={1677} height={938} alt="" />}
      >
        <div className="auth-success-status">
          <span className="auth-success-check" aria-hidden="true"><Check size={21} strokeWidth={2.5} /></span>
          <div className="min-w-0">
            <p className="font-bold">Verified address</p>
            <p className="text-sm [overflow-wrap:anywhere]">{email}</p>
          </div>
        </div>
        <Link className="welcome-action welcome-action-primary auth-submit auth-success-continue w-full" to="/login" state={{ email, verified: true }}>Continue to log in now</Link>
        {!liveAuthConfigured && <p className="auth-demo">Demo verification. No email was sent.</p>}
      </AuthLayout>
    )
  }

  return (
    <AuthLayout
      title={recovery ? "Verify reset code" : "Verify your email"}
      compact
      intro={
        <>
          {recovery ? "Enter the six-digit reset code for this address." : "Enter the six-digit code to verify your email."}
          <span className="mt-1 flex flex-wrap justify-center gap-x-2">
            <strong className="min-w-0 [overflow-wrap:anywhere] text-ink">{email}</strong>
            <Link className="auth-text-action" to={recovery ? '/forgot-password' : state.purpose === 'verification' ? '/request-verification' : '/register'} state={{ email, draft: { ...state.draft, email } }}>Wrong email?</Link>
          </span>
        </>
      }
      artwork={<img className="auth-email-illustration auth-email-illustration-pending" src={pendingEmailIllustration} width={576} height={322} alt="" />}
    >
      <form className="auth-form" noValidate onSubmit={submit}>
        <div>
          <label htmlFor="verification-code" className="sr-only">Six-digit verification code</label>
          <InputOTP
            ref={otp}
            id="verification-code"
            maxLength={6}
            pattern={REGEXP_ONLY_DIGITS}
            inputMode="numeric"
            autoComplete="one-time-code"
            disabled={expired || pending}
            aria-invalid={!expired && Boolean(error)}
            aria-describedby={[!liveAuthConfigured && 'demo-code', error && 'verification-error'].filter(Boolean).join(' ') || undefined}
            value={expired ? '' : code}
            pasteTransformer={text => text.replace(/[^0-9]/g, '')}
            onChange={value => {
              setCode(value)
              setError('')
              if (value.length === 6) checkCode(value)
            }}
          >
            <InputOTPGroup>
              <InputOTPSlot index={0} />
              <InputOTPSlot index={1} />
              <InputOTPSlot index={2} />
            </InputOTPGroup>
            <InputOTPSeparator />
            <InputOTPGroup>
              <InputOTPSlot index={3} />
              <InputOTPSlot index={4} />
              <InputOTPSlot index={5} />
            </InputOTPGroup>
          </InputOTP>
          {error && <p className="auth-error text-center" id="verification-error" role="alert">{error}</p>}
        </div>
        {expired ? (
          <p className="auth-expired" role="status">
            <CircleAlert size={18} aria-hidden="true" />
            <span><strong>Code expired.</strong> Send a new code to continue.</span>
          </p>
        ) : (
          <p className="auth-expiry">
            <Clock3 size={16} aria-hidden="true" />
            <span>Code expires in <span className="tabular-nums">{countdown}</span></span>
          </p>
        )}
        <button className="welcome-action welcome-action-primary auth-submit" type="submit" disabled={pending || (!expired && code.length < 6)}>
          {expired ? 'Send a new code' : recovery ? 'Verify code' : 'Verify email'}
        </button>
      </form>
      {!expired && (
        <p className="auth-footer">
          Didn’t get an email? Check your spam folder.{' '}
          {resendSeconds > 0 ? <span className="tabular-nums">Resend in {resendSeconds}s</span> : (
            <button className="auth-text-action" type="button" disabled={pending} onClick={resend}>Resend code</button>
          )}
        </p>
      )}
      {!liveAuthConfigured && <p className="auth-demo" id="demo-code">This preview sends no email. {expired ? 'Request a fresh demo code to continue.' : <>Use <strong className="tabular-nums">{demoCode}</strong> to test verification.</>}</p>}
      <p className="auth-footer" role="status">{notice}</p>
    </AuthLayout>
  )
}
