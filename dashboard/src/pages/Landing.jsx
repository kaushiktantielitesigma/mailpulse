import { useEffect, useState } from 'react'
import { navigate } from '../router.js'
import BrandLogo from '../components/BrandLogo.jsx'

const START = '/getting-started'
const HERO_LAPTOP = '/images/Gmail_Email_Analytics_Dashboard.png'
const HERO_CARD = '/images/hero-gmail-card.png?v=3'
const HERO_WAVE = '/images/Blue_Wave_Background.png'

const FEATURE_TABS = [
  { id: 'tracking', label: 'Email Tracking', icon: 'mail' },
  { id: 'links', label: 'Link Tracking', icon: 'link' },
  { id: 'notif', label: 'Manage Notification', icon: 'bell' },
  { id: 'secure', label: 'Secure Sharing', icon: 'lock' },
  { id: 'analytics', label: 'Analytics', icon: 'chart' },
]

const FEATURE_DETAIL = {
  tracking: {
    tag: 'Email Tracking',
    title: 'Know when your emails are read',
    body: 'Get real-time read receipts, so you always know when your emails are opened.',
    bullets: ['Real-time email opens', 'Multiple recipient tracking', 'Simple read & unread indicators'],
  },
  links: {
    tag: 'Link Tracking',
    title: 'See which links get clicked',
    body: 'Track clicks on links in your emails so you know what recipients care about.',
    bullets: ['Click counts per email', 'Early-access on Free', 'Clear activity in the dashboard'],
  },
  notif: {
    tag: 'Notifications',
    title: 'Stay notified, your way',
    body: 'Desktop and in-Gmail alerts when opens or clicks happen — tuned to your preferences.',
    bullets: ['First-open alerts', 'Re-open & multi-open options', 'Link-click notifications'],
  },
  secure: {
    tag: 'Secure Sharing',
    title: 'Tracking that stays in your control',
    body: 'No mailbox read access. You choose which emails to track, one send at a time.',
    bullets: ['Per-email tracking switch', 'No message bodies stored', 'Google sign-in only'],
  },
  analytics: {
    tag: 'Analytics',
    title: 'Understand your outreach',
    body: 'Dashboard activity, contacts, and performance views built around your tracked sends.',
    bullets: ['Latest activity feed', 'Email tracking list', 'My performance overview'],
  },
}

const MORE = [
  { title: 'Email Tracking', body: 'Know when emails are opened', icon: 'mail' },
  { title: 'Link Tracking', body: 'Track clicks on your links', icon: 'link' },
  { title: 'Manage Notification', body: 'Stay updated with real-time alerts', icon: 'bell' },
  { title: 'Secure Sharing', body: 'Share emails & files safely', icon: 'lock' },
  { title: 'Analytics', body: 'Measure performance with clear insights', icon: 'chart' },
]

const PLANS_UI = [
  {
    id: 'free',
    name: 'Free',
    monthly: 0,
    yearly: 0,
    features: ['Open detection with ✓✓ marks', 'Dashboard & activity feed', 'Early-access link tracking', 'Gmail integration'],
    cta: 'Get Started Free',
    available: true,
  },
  {
    id: 'pro',
    name: 'Pro',
    monthly: 1.99,
    yearly: 1.59,
    badge: 'Most Popular',
    features: ['Unlimited tracking', 'Link click tracking', 'Campaigns & analytics', 'Priority support'],
    cta: 'Start Pro Trial',
    available: false,
    highlight: true,
  },
  {
    id: 'business',
    name: 'Business',
    monthly: 3.99,
    yearly: 3.19,
    features: ['Everything in Pro', 'Team management', 'Advanced analytics', 'Dedicated support'],
    cta: 'Contact Sales',
    available: false,
  },
]

const QUOTES = [
  {
    name: 'Rohit Mehta',
    role: 'Sales Lead',
    text: 'MailPulse tells me when a prospect actually looked at my email. Follow-ups are no longer guesswork.',
  },
  {
    name: 'Priya Shah',
    role: 'Founder',
    text: 'The ✓✓ marks in Gmail are simple and clear. I finally know which intros need a nudge.',
  },
  {
    name: 'Amit Desai',
    role: 'Account Executive',
    text: 'Notifications keep me in flow without leaving Gmail. It shaved hours off my week.',
  },
]

function go(path) {
  return (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return
    e.preventDefault()
    navigate(path)
  }
}

export default function Landing() {
  const [tab, setTab] = useState('tracking')
  const [yearly, setYearly] = useState(true)
  const detail = FEATURE_DETAIL[tab]

  useEffect(() => {
    document.title = 'MailPulse — Track, Automate & Get More from Gmail'
    return () => { document.title = 'MailPulse' }
  }, [])

  useEffect(() => {
    const els = document.querySelectorAll('.lp-reveal')
    if (!('IntersectionObserver' in window)) {
      els.forEach((el) => el.classList.add('in'))
      return undefined
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) e.target.classList.add('in')
      },
      { threshold: 0.12, rootMargin: '0px 0px -6% 0px' },
    )
    els.forEach((el) => io.observe(el))
    return () => io.disconnect()
  }, [])

  return (
    <div className="lp">
      <header className="lp-nav">
        <div className="lp-shell lp-nav-inner">
          <a href="/" className="lp-brand" onClick={go('/')}>
            <BrandLogo variant="full" size="md" />
          </a>
          <nav>
            <a href="#pricing">Pricing</a>
            <a href="/login" className="lp-nav-login" onClick={go('/login')}>Log in</a>
            <a href={START} className="lp-btn lp-btn-sm" onClick={go(START)}>
              Get Started Free <span aria-hidden="true">→</span>
            </a>
          </nav>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-hero-wave-wrap" aria-hidden="true">
          <img className="lp-hero-wave" src={HERO_WAVE} alt="" decoding="async" />
        </div>
        <div className="lp-shell lp-hero-grid">
          <div className="lp-hero-copy">
            <h1>
              Track, Automate &amp; Get More{' '}
              <span className="lp-accent">from Gmail</span>
            </h1>
            <p className="lp-lead">
              Email tracking, mail merge, campaigns, eSignatures and more — all inside your Gmail.
            </p>
            <div className="lp-cta-row">
              <a href={START} className="lp-btn" onClick={go(START)}>
                Add to Gmail – It’s Free
              </a>
              <a href="#features" className="lp-btn ghost">
                <span className="lp-play" aria-hidden="true">▶</span> See How It Works
              </a>
            </div>
          </div>
          <div className="lp-hero-art">
            <div className="lp-hero-art-inner">
              <img
                className="lp-hero-laptop"
                src={HERO_LAPTOP}
                alt="Gmail analytics dashboard — opens, link clicks, and tracking"
                width={1630}
                height={965}
                decoding="async"
              />
              {/* Crisp HTML card — PNG text softens when the full laptop scales down */}
              {/* <div className="lp-hero-status" aria-hidden="true">
                <div className="lp-hero-status-row">
                  <span className="lp-hero-status-ico eye" />
                  <span>Email Opened</span>
                  <span className="lp-hero-status-check" />
                </div>
                <div className="lp-hero-status-row">
                  <span className="lp-hero-status-ico link" />
                  <span>Link Clicked</span>
                  <span className="lp-hero-status-check" />
                </div>
                <div className="lp-hero-status-row">
                  <span className="lp-hero-status-ico chart" />
                  <span>Analytics</span>
                  <span className="lp-hero-status-check" />
                </div>
              </div> */}
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section lp-features lp-reveal" id="features">
        <div className="lp-shell">
          <div className="lp-tabs">
            {FEATURE_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`lp-tab${tab === t.id ? ' on' : ''}`}
                onClick={() => setTab(t.id)}
              >
                <span className={`lp-ico lp-ico-${t.icon}`} aria-hidden="true" />
                {t.label}
              </button>
            ))}
          </div>

          <div className="lp-feature-split">
            <div className="lp-feature-copy">
              <p className="lp-tag">{detail.tag}</p>
              <h2>{detail.title}</h2>
              <p className="lp-section-lead left">{detail.body}</p>
              <ul className="lp-bullets">
                {detail.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
              <a href={START} className="lp-text-link" onClick={go(START)}>Learn more →</a>
            </div>
            <div className="lp-feature-art">
              <img
                className="lp-feature-card"
                src={HERO_CARD}
                alt=""
                width={720}
                height={505}
                decoding="async"
                aria-hidden="true"
              />
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section lp-band lp-reveal">
        <div className="lp-shell">
          <div className="lp-band-panel lp-center">
            <h2>Everything you need for smarter emailing</h2>
            <div className="lp-more">
              {MORE.map((m) => (
                <article key={m.title}>
                  <span className={`lp-ico lp-ico-${m.icon}`} aria-hidden="true" />
                  <h3>{m.title}</h3>
                  <p>{m.body}</p>
                </article>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="lp-section lp-pricing lp-reveal" id="pricing">
        <div className="lp-shell lp-center">
          <h2>Choose the plan that fits your needs</h2>
          <div className="lp-billing">
            <button type="button" className={!yearly ? 'on' : ''} onClick={() => setYearly(false)}>Monthly</button>
            <button type="button" className={yearly ? 'on' : ''} onClick={() => setYearly(true)}>
              Yearly <em>Save 20%</em>
            </button>
          </div>
          <div className="lp-plans">
            {PLANS_UI.map((p) => {
              const price = yearly ? p.yearly : p.monthly
              return (
                <article key={p.id} className={`lp-plan${p.highlight ? ' hot' : ''}`}>
                  {p.badge && <div className="lp-plan-badge">{p.badge}</div>}
                  <h3>{p.name}</h3>
                  <p className="lp-price">
                    ${price.toFixed(price % 1 ? 2 : 0)} <span>/month</span>
                  </p>
                  <ul>
                    {p.features.map((f) => (
                      <li key={f}>{f}</li>
                    ))}
                  </ul>
                  {p.available ? (
                    <a href={START} className="lp-btn block" onClick={go(START)}>{p.cta}</a>
                  ) : (
                    <a href="/plans" className={`lp-btn block${p.highlight ? '' : ' ghost-dark'}`} onClick={go('/plans')}>
                      {p.cta}
                    </a>
                  )}
                </article>
              )
            })}
          </div>
          <p className="lp-plans-note">
            Free is available now. Pro and Business pricing is illustrative — details may change.{' '}
            <a href="/plans" onClick={go('/plans')}>See full plans →</a>
          </p>
        </div>
      </section>

      <section className="lp-section lp-quotes-sec lp-reveal">
        <div className="lp-shell lp-center">
          <h2>Loved by professionals worldwide</h2>
          <div className="lp-quotes">
            {QUOTES.map((q) => (
              <blockquote key={q.name}>
                <p>“{q.text}”</p>
                <footer>
                  <span className="lp-avatar" aria-hidden="true">{q.name[0]}</span>
                  <div>
                    <b>{q.name}</b>
                    <small>{q.role}</small>
                  </div>
                </footer>
              </blockquote>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-shell lp-cta-banner lp-reveal">
        <div className="lp-cta-banner-inner">
          <h2>Make Gmail more powerful with MailPulse</h2>
          <a href={START} className="lp-btn light" onClick={go(START)}>Add to Gmail – It’s Free</a>
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-shell lp-foot-grid">
          <div className="lp-foot-brand-col">
            <a href="/" className="lp-brand" onClick={go('/')}>
              <BrandLogo variant="full" size="md" tone="dark" className="lp-foot-logo" />
            </a>
            <p>Track opens and clicks from Gmail — without reading your mailbox.</p>
          </div>
          <div>
            <h4>Product</h4>
            <a href="#features">Email Tracking</a>
            <a href="#features">Link Tracking</a>
            <a href="#features">Notifications</a>
            <a href="#features">Analytics</a>
          </div>
          <div>
            <h4>Company</h4>
            <a href="#pricing">Pricing</a>
            <a href="/plans" onClick={go('/plans')}>Plans</a>
            <a href="/login" onClick={go('/login')}>Log in</a>
            <a href={START} onClick={go(START)}>Get started</a>
          </div>
          <div className="lp-foot-news">
            <h4>Stay in the loop</h4>
            <form
              className="lp-news"
              onSubmit={(e) => {
                e.preventDefault()
                navigate(START)
              }}
            >
              <input type="email" name="email" placeholder="Enter your email" required aria-label="Email" />
              <button type="submit" aria-label="Subscribe">→</button>
            </form>
          </div>
        </div>
        <div className="lp-foot-bottom">
          <div className="lp-shell">
            <p>© {new Date().getFullYear()} MailPulse. All rights reserved.</p>
            <p className="lp-fine">Open detection is approximate. Disclose tracking when required.</p>
          </div>
        </div>
        <div className="lp-gmail-wave" aria-hidden="true" />
      </footer>
    </div>
  )
}
