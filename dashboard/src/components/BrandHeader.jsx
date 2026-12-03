import { navigate } from '../router.js'

export default function BrandHeader({ right }) {
  return (
    <header className="mk-header">
      <a href="/" className="brand-link" onClick={(e) => { e.preventDefault(); navigate('/') }}>
        <span className="logo">✓✓</span> MailPulse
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
