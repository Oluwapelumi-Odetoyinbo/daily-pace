import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/rethink-sans'
import { StrictMode, type ReactNode, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation } from 'react-router'
import { WelcomePage } from './WelcomePage'
import { DashboardPage } from './DashboardPage'
import { CategoryPage } from './CategoryPage'
import { RecoveryPage } from './auth/RecoveryPage'
import { LoginPage } from './auth/LoginPage'
import { RegisterPage } from './auth/RegisterPage'
import { VerifyEmailPage } from './auth/VerifyEmailPage'
import { type AccountProfile, monitorSession, restoreSession, useSession } from './auth/session'
import './theme.css'
import './welcome.css'
import './auth/auth.css'

function PendingPage({ title, message }: { title: string; message: string }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-md rounded-card bg-surface p-8">
        <h1 className="font-display text-4xl font-extrabold tracking-tight">{title}</h1>
        <p className="mt-3 text-muted">{message}</p>
        <Link className="welcome-action welcome-action-primary mt-8 w-fit px-7" to="/">
          Back to welcome
        </Link>
      </div>
    </main>
  )
}

const protectedPaths = new Set(['/dashboard', '/expenses', '/categories'])

function safeReturnPath(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/dashboard'
  const url = new URL(value, window.location.origin)
  if (url.origin !== window.location.origin || !protectedPaths.has(url.pathname)) return '/dashboard'
  return url.pathname + url.search + url.hash
}

function SessionMonitor() {
  useEffect(monitorSession, [])
  return null
}

function SessionStatus({ status }: { status: 'checking' | 'unavailable' | 'forbidden' }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-md rounded-card bg-surface p-8">
        <h1 className="font-display text-3xl font-extrabold">
          {status === 'checking' ? 'Checking your session' : status === 'forbidden' ? 'Session check blocked' : 'Session check unavailable'}
        </h1>
        {status === 'checking' ? <p className="mt-3 text-muted" role="status">Loading Daily Pace…</p>
          : <>
            <p className="mt-3 text-muted" role="alert">{status === 'forbidden'
              ? 'Daily Pace couldn’t verify the session request. Check that you’re using the app’s address and try again.'
              : 'Daily Pace couldn’t check your session. Try again when you’re connected.'}</p>
            <button className="welcome-action welcome-action-primary mt-5 w-fit px-7" type="button"
              onClick={() => void restoreSession(true)}>Try again</button>
          </>}
      </div>
    </main>
  )
}

function ProtectedPage({ render }: { render: (profile: AccountProfile) => ReactNode }) {
  const session = useSession()
  const location = useLocation()
  if (session.status === 'signed-in') return render(session.profile)
  if (session.status === 'signed-out') {
    return <Navigate to="/login" replace state={{ returnTo: safeReturnPath(location.pathname + location.search + location.hash) }} />
  }
  return <SessionStatus status={session.status} />
}

function LoginRoute() {
  const session = useSession()
  const { state } = useLocation()
  if (session.status === 'signed-in') return <Navigate to={safeReturnPath(state?.returnTo)} replace />
  if (session.status === 'signed-out') return <LoginPage />
  return <SessionStatus status={session.status} />
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionMonitor />
      <Routes>
        <Route path="/" element={<WelcomePage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-email" element={<VerifyEmailPage />} />
        <Route path="/forgot-password" element={<RecoveryPage key="request" />} />
        <Route path="/request-verification" element={<RecoveryPage key="verification" verification />} />
        <Route path="/verify-reset-code" element={<VerifyEmailPage recovery />} />
        <Route path="/reset-password" element={<RecoveryPage key="reset" reset />} />
        <Route path="/login" element={<LoginRoute />} />
        <Route path="/dashboard" element={<ProtectedPage render={profile => <DashboardPage key={profile.id} profile={profile} />} />} />
        <Route path="/expenses" element={<ProtectedPage render={() => <Navigate to="/dashboard?view=Expenses" replace />} />} />
        <Route path="/categories" element={<ProtectedPage render={profile => <CategoryPage accountId={profile.id} />} />} />
        <Route path="/demo/dashboard" element={<DashboardPage />} />
        <Route path="*" element={<PendingPage title="Page not found" message="Return to the Daily Pace welcome page." />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
