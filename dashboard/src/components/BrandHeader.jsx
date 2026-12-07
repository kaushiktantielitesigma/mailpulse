import { navigate } from '../router.js'
import BrandLogo from './BrandLogo.jsx'

/** Onboarding pages pass home={false} so the logo does not jump into the dashboard mid-flow. */
export default function BrandHeader({ right, home = true }) {
  return (
    <header className="mk-header">
      <a
        href={home ? '/' : undefined}
        className="brand-link"
        onClick={(e) => {
          e.preventDefault()
          if (home) navigate('/')
        }}
      >
        <BrandLogo variant="icon" size="md" />
        MailPulse
      </a>
      <div>{right}</div>
    </header>
  )
}

export const StepDots = ({ step }) => (
  <div className="steps" aria-label={`Step ${step} of 3`}>
    {[1, 2, 3].map((n) => (
      <span key={n} className={`step ${n === step ? 'on' : n < step ? 'done' : ''}`} />
    ))}
  </div>
)
