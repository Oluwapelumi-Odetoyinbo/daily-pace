import { Eye, EyeOff } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { AuthLayout } from './AuthLayout'
import { startDemoChallenge } from './demoVerification'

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

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const read = (name: Field) => String(data.get(name) ?? '')
    const email = read('email').trim()
    navigate('/verify-email', {
      state: {
        ...startDemoChallenge(email || 'demo@example.com'),
        draft: { firstName: read('firstName').trim(), lastName: read('lastName').trim(), nickname: read('nickname').trim() },
      },
    })
  }

  return (
    <AuthLayout
      title="Create account"
      layout="split"
      intro="Start building better spending habits, one day at a time."
    >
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
                    <div className="auth-field">
                        <input
                          id={name}
                          name={name}
                          type={secret && !show ? 'password' : name === 'email' ? 'email' : 'text'}
                          placeholder={placeholder}
                          defaultValue={!secret && typeof state?.draft?.[name] === 'string' ? state.draft[name] : undefined}
                          autoComplete={autoComplete}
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
                  </div>
                )
              })}
            </div>
          </fieldset>
        ))}
      </form>
      <div className="register-actions">
        <button className="welcome-action welcome-action-primary auth-submit w-full" type="submit" form="register-form">Create account</button>
        <p className="auth-footer">Already have an account? <Link className="auth-text-action" to="/login">Log in</Link></p>
      </div>
    </AuthLayout>
  )
}
