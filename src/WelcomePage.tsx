import { Link } from 'react-router'
import illustration from './assets/welcome-illustration.png'
import { Brand } from './Brand'

export function WelcomePage() {
  return (
    <main className="welcome">
      <header className="welcome-brand flex">
        <Brand />
      </header>

      <div className="welcome-copy">
        <h1 className="welcome-heading font-display font-extrabold">
          Build a healthier <span>money rhythm.</span>
        </h1>
        <p className="mx-auto mt-4 max-w-[34ch] text-base leading-relaxed text-muted sm:text-lg lg:mx-0 lg:mt-6">
          Track spending, plan your budget, and reach your goals one day at a time.
        </p>
      </div>

      <figure className="welcome-art">
        <img
          src={illustration}
          width={1492}
          height={1054}
          alt=""
          fetchPriority="high"
        />
      </figure>

      <nav aria-label="Account" className="welcome-actions">
        <Link className="welcome-action welcome-action-primary" to="/register">
          Create account
        </Link>
        <Link className="welcome-action welcome-action-secondary" to="/login">
          Log in
        </Link>
      </nav>
    </main>
  )
}
