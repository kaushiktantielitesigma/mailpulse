import { useEffect, useState } from 'react'
import { getAuth, selectPlan } from '../services/api.js'
import { sendAuthToExtension } from '../services/extensionBridge.js'
import { navigate } from '../router.js'
import BrandHeader, { StepDots } from '../components/BrandHeader.jsx'
import { COMPARE, PLANS } from '../planData.js'

export const GMAIL_URL = 'https://mail.google.com/mail/u/0/#inbox'

const Cell = ({ v }) =>
  v === true ? <span className="yes">✓</span>
    : v === 'soon' ? <span className="soon">Soon</span>
    : v === 'early' ? <span className="yes" title="Free during early access">✓ <em className="soon">early access</em></span>
    : <span className="no">–</span>

export default function Pricing() {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [redirecting, setRedirecting] = useState(false)
  const authed = !!getAuth()?.token

  // Pricing is step 2: signing in (step 1) comes first.
  useEffect(() => {
    if (!authed) navigate('/getting-started', { replace: true })
  }, [authed])

  const startFree = async () => {
    setBusy(true)
    setError('')
    try {
      const auth = await selectPlan('free')
      sendAuthToExtension(auth, { welcome: true }) // extension shows its welcome + notification setup in Gmail
      setRedirecting(true)
      // Same tab → Gmail only. Do not open the dashboard after onboarding.
      window.setTimeout(() => {
        window.location.replace(GMAIL_URL)
      }, 600)
    } catch (err) {
      setError(err.status === 401 ? 'Your session expired. Please sign in again.' : err.message)
      setBusy(false)
    }
  }

  if (!authed) return null

  return (
    <div className="mk-page">
      <BrandHeader home={false} />
      <main className="mk-wide">
        <StepDots step={2} />
        <h1 className="mk-title">Choose the plan that best fits your needs</h1>
        <p className="mk-sub">Start free today. Paid plans are on the way and will never be required for the features below.</p>

        {error && <div className="error" style={{ maxWidth: 520, margin: '0 auto 14px' }}>{error}</div>}

        {redirecting ? (
          <div className="redirecting">
            <div className="spinner" />
            <b>You're all set! Taking you to Gmail…</b>
            <a href={GMAIL_URL}>Click here if nothing happens</a>
          </div>
        ) : (
          <div className="plans">
            {PLANS.map((p) => (
              <div key={p.id} className={`plan ${p.available ? 'featured' : 'muted-plan'}`}>
                {p.available && <div className="ribbon">Available now</div>}
                <h3>{p.name}</h3>
                <div className="price">{p.price}</div>
                <div className="price-sub">{p.sub}</div>
                <p className="tagline">{p.tagline}</p>
                <button className={`btn ${p.available ? 'black' : 'ghost'} wide`} disabled={!p.available || busy} onClick={p.available ? startFree : undefined}>
                  {p.available && busy ? 'Please wait…' : p.cta}
                </button>
                <ul>
                  {p.features.map((f) => {
                    // Planned features of unavailable plans are NOT checked: they don't exist yet.
                    const live = p.available || f.startsWith('Everything in')
                    return (
                      <li key={f} className={live ? '' : 'planned'}>
                        <span className={live ? 'yes' : 'no'}>{live ? '✓' : '○'}</span> {f}
                        {!live && <em className="soon">planned</em>}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ))}
          </div>
        )}

        <h2 className="mk-h2">Compare plans</h2>
        <div className="compare">
          <table>
            <thead><tr><th>Feature</th><th>Free</th><th>Pro</th><th>Team</th></tr></thead>
            <tbody>
              {COMPARE.map(([name, ...cells]) => (
                <tr key={name}><td>{name}</td>{cells.map((c, i) => (<td key={i} className="c"><Cell v={c} /></td>))}</tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="fine">“Open detected” is an approximate signal: images can be blocked, cached or preloaded by mail clients and scanners.</p>
      </main>
    </div>
  )
}
