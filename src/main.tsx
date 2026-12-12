import '@fontsource-variable/bricolage-grotesque'
import '@fontsource-variable/rethink-sans'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router'
import { WelcomePage } from './WelcomePage'
import { DashboardPage } from './DashboardPage'
import { CategoryPage } from './CategoryPage'
import { RecoveryPage } from './auth/RecoveryPage'
import { LoginPage } from './auth/LoginPage'
import { RegisterPage } from './auth/RegisterPage'
import { VerifyEmailPage } from './auth/VerifyEmailPage'
import { useAccount } from './auth/session'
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

function AccountDashboard() {
  const account = useAccount()
  return account ? <DashboardPage key={account.id} profile={account} /> : <Navigate to="/login" replace />
}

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
        <Route path="/login" element={<LoginPage />} />
        <Route path="/dashboard" element={<AccountDashboard />} />
        <Route path="/categories" element={<CategoryPage />} />
        <Route path="/demo/dashboard" element={<DashboardPage />} />
        <Route path="*" element={<PendingPage title="Page not found" message="Return to the Daily Pace welcome page." />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>,
)
