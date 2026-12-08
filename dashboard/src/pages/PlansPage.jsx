import { useEffect } from 'react'
import { getAuth } from '../services/api.js'
import { navigate } from '../router.js'
import BrandLogo from '../components/BrandLogo.jsx'
import { COMPARE, PLAN_NOTE, PLANS } from '../planData.js'

const START = '/getting-started'
const DASH = '/latest-activity'

const Cell = ({ v }) =>
  v === true ? <span className="pp-yes">✓</span>
    : v === 'soon' ? <span className="pp-soon">Soon</span>
    : v === 'early' ? <span className="pp-yes" title="Free during early access">✓ <em className="pp-soon">early</em></span>
    : <span className="pp-no">–</span>

function go(path) {
  return (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return
    e.preventDefault()
    navigate(path)
  }
}

export default function PlansPage() {
  const auth = getAuth()
  const current = (auth?.plan || 'free').toLowerCase()
  const signedIn = !!auth?.token

  useEffect(() => {
    document.title = 'Plans & pricing — MailPulse'
    return () => { document.title = 'MailPulse' }
  }, [])

  return (
    <div className="pp">
      <header className="pp-nav">
        <div className="pp-shell pp-nav-inner">
          <a href={signedIn ? DASH : '/'} className="pp-brand" onClick={go(signedIn ? DASH : '/')}>
            <BrandLogo variant="full" size="md" tone="dark" className="pp-logo-full" />
          </a>
          <nav>
            {signedIn ? (
              <>
                <a href={DASH} onClick={go(DASH)}>Back to dashboard</a>
                <span className="pp-pill">{current === 'free' ? 'Free' : current}</span>
              </>
            ) : (
              <>
                <a href="/" onClick={go('/')}>Home</a>
                <a href="/login" onClick={go('/login')}>Sign in</a>
                <a href={START} className="pp-btn" onClick={go(START)}>Add to Gmail</a>
              </>
            )}
          </nav>
        </div>
      </header>

      <section className="pp-hero">
        <div className="pp-hero-grid" aria-hidden="true" />
        <div className="pp-shell">
          <h1>Plans &amp; pricing</h1>
          <p className="pp-lead">
            Start on Free today. Pro and Team are coming — we have not locked prices or the exact feature packs yet.
          </p>
          <p className="pp-note">{PLAN_NOTE}</p>
        </div>
      </section>

      <section className="pp-shell pp-cards">
        {PLANS.map((p) => {
          const mine = signedIn && p.id === current
          return (
            <article key={p.id} className={`pp-card${p.available ? ' live' : ''}${mine ? ' mine' : ''}`}>
              <div className="pp-badge">
                {mine ? 'Your plan' : p.available ? 'Available now' : 'Coming soon'}
              </div>
              <h2>{p.name}</h2>
              <p className="pp-price">{p.price}</p>
              <p className="pp-sub">{p.sub}</p>
              <p className="pp-tag">{p.tagline}</p>
              {mine ? (
                <span className="pp-btn ghost block">Current plan</span>
              ) : p.available ? (
                <a
                  href={signedIn ? '/settings/plan' : START}
                  className="pp-btn block"
                  onClick={go(signedIn ? '/settings/plan' : START)}
                >
                  {signedIn ? 'Manage in Settings' : p.cta}
                </a>
              ) : (
                <span className="pp-btn ghost block">Coming soon</span>
              )}
              <ul>
                {p.features.map((f) => {
                  const live = p.available || f.startsWith('Everything in')
                  return (
                    <li key={f} className={live ? '' : 'dim'}>
                      <span className={live ? 'pp-yes' : 'pp-no'}>{live ? '✓' : '○'}</span>
                      {f}
                      {!live && <em className="pp-soon">planned</em>}
                    </li>
                  )
                })}
              </ul>
            </article>
          )
        })}
      </section>

      <section className="pp-shell pp-compare-wrap">
        <h2>Compare at a glance</h2>
        <p className="pp-compare-lead">A draft map of Free vs what we expect in Pro and Team. Subject to change.</p>
        <div className="pp-compare">
          <table>
            <thead>
              <tr>
                <th>Feature</th>
                <th>Free</th>
                <th>Pro</th>
                <th>Team</th>
              </tr>
            </thead>
            <tbody>
              {COMPARE.map(([name, ...cells]) => (
                <tr key={name}>
                  <td>{name}</td>
                  {cells.map((c, i) => (
                    <td key={i} className="c"><Cell v={c} /></td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="pp-shell pp-finale">
        <h2>Ready to track opens in Gmail?</h2>
        <p>Free includes open detection, Sent marks, alerts, and the dashboard. No card needed.</p>
        {signedIn ? (
          <a href={DASH} className="pp-btn" onClick={go(DASH)}>Go to dashboard</a>
        ) : (
          <a href={START} className="pp-btn" onClick={go(START)}>Add to Gmail — it’s free</a>
        )}
      </section>

      <footer className="pp-foot">
        <div className="pp-shell pp-foot-inner">
          <span>© {new Date().getFullYear()} MailPulse</span>
          <a href={signedIn ? DASH : '/'} onClick={go(signedIn ? DASH : '/')}>
            {signedIn ? 'Dashboard' : 'Home'}
          </a>
          {signedIn && (
            <a href="/settings/plan" onClick={go('/settings/plan')}>Settings → Plan</a>
          )}
        </div>
      </footer>
    </div>
  )
}
