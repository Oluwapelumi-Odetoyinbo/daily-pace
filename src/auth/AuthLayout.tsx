import { type ReactNode, useEffect, useRef } from 'react'
import { Brand } from '../Brand'

type Props = {
  title: string
  children: ReactNode
  artwork?: ReactNode
  intro: ReactNode
  layout?: 'split' | 'centered' | 'success'
  compact?: boolean
}

export function AuthHeader() {
  return (
    <div className="auth-header">
      <Brand />
    </div>
  )
}

export function AuthLayout({ title, children, artwork, intro, layout = 'centered', compact = false }: Props) {
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    heading.current?.focus()
  }, [title])

  return (
    <main className="auth-page" data-layout={layout} data-compact={compact || undefined}>
      <div className="auth-shell">
        <AuthHeader />
        <div className="auth-body">
          <div className="auth-lead">
            {artwork}
            <h1 ref={heading} tabIndex={-1} className="auth-title">{title}</h1>
            <p className="auth-intro">{intro}</p>
          </div>
          <div className="auth-content">{children}</div>
        </div>
      </div>
    </main>
  )
}
