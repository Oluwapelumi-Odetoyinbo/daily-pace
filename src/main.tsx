import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/rethink-sans'
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useParams } from 'react-router'
import { WelcomePage } from './WelcomePage'
import { DashboardPage } from './DashboardPage'
import { CategoryPage } from './CategoryPage'
import { RecoveryPage } from './auth/RecoveryPage'
import { LoginPage } from './auth/LoginPage'
import { RegisterPage } from './auth/RegisterPage'
import { VerifyEmailPage } from './auth/VerifyEmailPage'
import { restoreSession, type AccountProfile, useAccount, useSessionStatus } from './auth/session'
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
const uuidPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
const deepLinkPattern = /^\/(?:notifications|reminders|savings\/plans)\/[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

function safeReturnPath(value: unknown) {
  if (typeof value !== 'string' || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/dashboard'
  const url = new URL(value, window.location.origin)
  if (url.origin !== window.location.origin) return '/dashboard'
  if (!protectedPaths.has(url.pathname) && !deepLinkPattern.test(url.pathname)) return '/dashboard'
  return url.pathname + url.search + url.hash
}

/** Batch 7 deep links land in the matching dashboard section with the target id. */
function DeepLinkRoute({ view, param }: { view: string; param?: string }) {
  const { id } = useParams()
  const valid = id && uuidPattern.test(id)
  const search = valid && param
    ? `?view=${view}&${param}=${encodeURIComponent(id)}`
    : `?view=${view}`
  return <Navigate to={`/dashboard${search}`} replace />
}

function SessionLoadingPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-6" aria-busy="true">
      <div className="w-full max-w-md rounded-card bg-surface p-8 text-center">
        <p className="font-display text-2xl font-extrabold tracking-tight">Daily Pace</p>
        <p className="mt-3 text-muted" role="status">Restoring your session…</p>
      </div>
    </main>
  )
}

function SessionErrorPage() {
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="w-full max-w-md rounded-card bg-surface p-8 text-center">
        <h1 className="font-display text-2xl font-extrabold tracking-tight">We couldn’t restore your session</h1>
        <p className="mt-3 text-muted">Check your connection and try again. You have not been signed out.</p>
        <button
          className="welcome-action welcome-action-primary mt-8 w-fit px-7"
          type="button"
          onClick={() => { void restoreSession() }}
        >
          Try again
        </button>
      </div>
    </main>
  )
}

function ProtectedPage({ render }: { render: (profile: AccountProfile) => ReactNode }) {
  const account = useAccount()
  const status = useSessionStatus()
  const location = useLocation()
  if (account) return render(account)
  // Wait for the cookie-session restore before deciding signed-out, so a
  // refresh or deep link does not bounce through login.
  if (status === 'initializing') return <SessionLoadingPage />
  if (status === 'error') return <SessionErrorPage />
  return <Navigate to="/login" replace state={{ returnTo: safeReturnPath(location.pathname + location.search + location.hash) }} />
}

function LoginRoute() {
  const account = useAccount()
  const status = useSessionStatus()
  const { state } = useLocation()
  if (account) return <Navigate to={safeReturnPath(state?.returnTo)} replace />
  if (status === 'initializing') return <SessionLoadingPage />
  // On restore error the login form still renders; signing in replaces
  // whatever session state the failed restore could not confirm.
  return <LoginPage />
}

// Restore the HttpOnly cookie session once at startup (no-op in demo mode).
void restoreSession()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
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
        <Route path="/notifications/:id" element={<ProtectedPage render={() => <DeepLinkRoute view="Inbox" param="notification" />} />} />
        <Route path="/savings/plans/:id" element={<ProtectedPage render={() => <DeepLinkRoute view="Savings" param="plan" />} />} />
        <Route path="/reminders/:id" element={<ProtectedPage render={() => <DeepLinkRoute view="Reminders" param="reminder" />} />} />
        <Route path="/notifications" element={<ProtectedPage render={() => <Navigate to="/dashboard?view=Inbox" replace />} />} />
        <Route path="/demo/dashboard" element={<DashboardPage />} />
        <Route path="*" element={<PendingPage title="Page not found" message="Return to the Daily Pace welcome page." />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)