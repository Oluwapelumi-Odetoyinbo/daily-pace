import { Eye, EyeOff } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { AuthLayout } from './AuthLayout'
import { startDemoChallenge } from './demoVerification'
import { ApiError, liveAuthConfigured, request } from './session'
import { failureMessage } from './accountFlows'

const fields = [
  { name: 'firstName', label: 'First name', placeholder: 'Ada', autoComplete: 'given-name' },
  { name: 'lastName', label: 'Last name', placeholder: 'Bello', autoComplete: 'family-name' },
  { name: 'nickname', label: 'Nickname', placeholder: 'What should we call you?', autoComplete: 'nickname' },
  { name: 'email', label: 'Email address', placeholder: 'you@example.com', autoComplete: 'email' },
  { name: 'password', label: 'Password', placeholder: 'Enter a password', autoComplete: 'new-password' },
  { name: 'confirmPassword', label: 'Confirm password', placeholder: 'Repeat your password', autoComplete: 'new-password' },
] as const

const sections = [
  { label: 'Your details', fields: fields.slice(0, 4) },
  { label: 'Account security', fields: fields.slice(4) },
]

type Field = typeof fields[number]['name']

export function RegisterPage() {
  const navigate = useNavigate()
  const { state } = useLocation()
  const [visible, setVisible] = useState({ password: false, confirmPassword: false })

  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<Field, string>>>({})

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const read = (name: Field) => String(data.get(name) ?? '')
    const email = read('email').trim()
    if (pending) return
    const draft = { firstName: read('firstName').trim(), lastName: read('lastName').trim(), nickname: read('nickname').trim() }
    setError('')
    setFieldErrors({})
    setPending(true)
    try {
      const result = liveAuthConfigured ? await request<{ email: string }>('/api/auth/register', {
        body: { ...draft, nickname: draft.nickname || null, email, password: read('password'), confirmPassword: read('confirmPassword') },
      }) : { email: email || 'demo@example.com' }
      navigate('/verify-email', { state: { ...startDemoChallenge(result.email), draft } })
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 400) {
        const next: Partial<Record<Field, string>> = {}
        const general: string[] = []
        for (const [key, messages] of Object.entries(failure.fields)) {
          const field = fields.find(({ name }) => name.toLowerCase() === key.toLowerCase())
          if (field) next[field.name] = messages.join(' ')
          else general.push(...messages)
        }
        setFieldErrors(next)
        setError(general.join(' ') || (Object.keys(next).length ? 'Check the highlighted fields.' : failureMessage(failure)))
        const firstError = fields.find(({ name }) => next[name])
        if (firstError) (form.elements.namedItem(firstError.name) as HTMLInputElement | null)?.focus()
      } else {
        setError(failureMessage(failure, undefined, 'An account already uses this email. Log in or reset your password.'))
      }
    } finally {
      setPending(false)
    }
  }

  return (
    <AuthLayout
      title="Create account"
      layout="split"
      intro="Start building better spending habits, one day at a time."
    >
      {!liveAuthConfigured && <p className="auth-demo">Demo mode. Use fictional details to preview signup.</p>}
      <form id="register-form" className="register-form" noValidate onSubmit={submit}>
        {sections.map(({ label: sectionLabel, fields: sectionFields }) => (
          <fieldset className="register-section" key={sectionLabel}>
            <legend>
              <span className="register-section-heading">
                {sectionLabel}
              </span>
            </legend>
            <div className="register-fields">
              {sectionFields.map(({ name, label, placeholder, autoComplete }) => {
                const secret = name === 'password' || name === 'confirmPassword'
                const show = secret && visible[name]

                return (
                  <div key={name} className="register-field" data-field={name}>
                    <label htmlFor={name}>
                      {label}{name === 'nickname' && <span className="font-normal text-muted"> (optional)</span>}
                    </label>
                    <div className="auth-field" data-invalid={Boolean(fieldErrors[name])}>
                        <input
                          id={name}
                          name={name}
                          type={secret && !show ? 'password' : name === 'email' ? 'email' : 'text'}
                          placeholder={placeholder}
                          defaultValue={!secret && typeof state?.draft?.[name] === 'string' ? state.draft[name] : undefined}
                          autoComplete={autoComplete}
                          aria-invalid={Boolean(fieldErrors[name])}
                          aria-describedby={fieldErrors[name] ? `${name}-error` : undefined}
                        />
                      {secret && (
                        <button
                          type="button"
                          className="auth-visibility"
                          aria-label={`${show ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
                          onClick={() => setVisible(current => ({ ...current, [name]: !current[name] }))}
                        >
                          {show ? <EyeOff size={19} aria-hidden="true" /> : <Eye size={19} aria-hidden="true" />}
                        </button>
                      )}
                    </div>
                    {fieldErrors[name] && <p className="auth-error" id={`${name}-error`}>{fieldErrors[name]}</p>}
                  </div>
                )
              })}
            </div>
          </fieldset>
        ))}
      </form>
      <div className="register-actions">
        {error && <p className="auth-error" role="alert">{error}</p>}
        <button className="welcome-action welcome-action-primary auth-submit w-full" type="submit" form="register-form" disabled={pending}>{pending ? 'Creating account…' : 'Create account'}</button>
        <p className="auth-footer">Already have an account? <Link className="auth-text-action" to="/login">Log in</Link></p>
      </div>
    </AuthLayout>
  )
}
