import { useEffect, useState } from 'react'
import { navigate } from '../router.js'
import BrandLogo from '../components/BrandLogo.jsx'

const START = '/getting-started'

const FEATURE_TABS = [
  { id: 'tracking', label: 'Email Tracking', icon: '✉' },
  { id: 'links', label: 'Link Tracking', icon: '🔗' },
  { id: 'notif', label: 'Manage Notification', icon: '🔔' },
  { id: 'secure', label: 'Secure Sharing', icon: '🛡' },
  { id: 'analytics', label: 'Analytics', icon: '📊' },
]

const FEATURE_DETAIL = {
  tracking: {
    title: 'Know when your emails are read.',
    body: 'Get real-time read receipts, so you always know when your emails are opened.',
    bullets: ['Real-time email opens', 'Multiple recipient tracking', 'Simple read & unread indicators'],
  },
  links: {
    title: 'See which links get clicked.',
    body: 'Track clicks on links in your emails so you know what recipients care about.',
    bullets: ['Click counts per email', 'Early-access on Free', 'Clear activity in the dashboard'],
  },
  notif: {
    title: 'Stay notified, your way.',
    body: 'Desktop and in-Gmail alerts when opens or clicks happen — tuned to your preferences.',
    bullets: ['First-open alerts', 'Re-open & multi-open options', 'Link-click notifications'],
  },
  secure: {
    title: 'Tracking that stays in your control.',
    body: 'No mailbox read access. You choose which emails to track, one send at a time.',
    bullets: ['Per-email tracking switch', 'No message bodies stored', 'Google sign-in only'],
  },
  analytics: {
    title: 'Understand your outreach.',
    body: 'Dashboard activity, contacts, and performance views built around your tracked sends.',
    bullets: ['Latest activity feed', 'Email tracking list', 'My performance overview'],
  },
}

const MORE = [
  { title: 'Mail Merge', body: 'Send personalized emails at scale — coming to MailPulse.', icon: '📑' },
  { title: 'Team Collaboration', body: 'Share outreach visibility across your team — planned.', icon: '👥' },
  { title: 'Data Security', body: 'Identity-only Google sign-in. We never ask to read your mailbox.', icon: '🔒' },
  { title: 'Automation', body: 'Follow-ups and reminders on the roadmap for Pro.', icon: '⚡' },
  { title: 'Gmail Integration', body: 'Works inside Gmail with ✓ / ✓✓ marks and a compose switch.', icon: '🅖' },
]

const PLANS_UI = [
  {
    id: 'free',
    name: 'Free',
    monthly: 0,
    yearly: 0,
    features: ['Open detection with ✓✓ marks', 'Dashboard & activity feed', 'Up to early-access link tracking', 'Gmail integration'],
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

function HeroVisual() {
  return (
    <div className="lp-hero-art" aria-hidden="true">
      <div className="lp-hero-blob" />
      <div className="lp-hero-burst" />
      <div className="lp-laptop">
        <div className="lp-laptop-bezel">
          <div className="lp-laptop-screen">
            <div className="lp-gmail-chrome">
              <span className="lp-gmail-dot" />
              <span className="lp-gmail-dot" />
              <span className="lp-gmail-dot" />
              <span className="lp-gmail-search">Search mail</span>
            </div>
            <div className="lp-gmail-row"><i className="open" /> Proposal for Q1 <em>✓✓</em></div>
            <div className="lp-gmail-row"><i /> Intro + deck <em>✓</em></div>
            <div className="lp-gmail-row"><i className="open" /> Follow-up today <em>✓✓</em></div>
            <div className="lp-gmail-row dim"><i /> Meeting notes <em>✓</em></div>
          </div>
        </div>
        <div className="lp-laptop-base" />
        <div className="lp-laptop-shadow" />
      </div>
      <div className="lp-float lp-float-stack">
        <div className="lp-float-row">
          <span className="lp-float-ico plane" />
          <div>
            <b>Open detected</b>
            <small>Alex opened your email</small>
          </div>
          <span className="lp-float-ok" />
        </div>
        <div className="lp-float-row">
          <span className="lp-float-ico check" />
          <div>
            <b>Link clicked</b>
            <small>1 click · just now</small>
          </div>
          <span className="lp-float-ok" />
        </div>
      </div>
    </div>
  )
}

function FeatureVisual() {
  return (
    <div className="lp-feature-art" aria-hidden="true">
      <div className="lp-inbox-card">
        <div className="lp-inbox-row"><span className="lp-tick">✓✓</span> Alex Chen · Proposal</div>
        <div className="lp-inbox-row dim"><span className="lp-tick silver">✓</span> Jordan · Intro</div>
        <div className="lp-inbox-row"><span className="lp-tick">✓✓</span> Sam · Follow-up</div>
      </div>
      <div className="lp-bubble orange">Opened 2 times</div>
      <div className="lp-bubble blue">Not opened yet</div>
    </div>
  )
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
            <BrandLogo variant="icon" size="md" />
            <span className="lp-wordmark"><span>Mail</span><span className="pulse">Pulse</span></span>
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
        <div className="lp-hero-bg" aria-hidden="true" />
        <div className="lp-shell lp-hero-grid">
          <div className="lp-hero-copy">
            <div className="lp-pill">
              <BrandLogo variant="icon" size="sm" />
              Email Productivity Suite for Gmail
            </div>
            <h1>
              Track, Automate &amp; Get More{' '}
              <span className="lp-accent">from Gmail</span>
            </h1>
            <p className="lp-lead">
              Email tracking, mail merge, campaigns, eSignatures and more — all inside your Gmail.
            </p>
            <div className="lp-cta-row">
              <a href={START} className="lp-btn" onClick={go(START)}>
                <BrandLogo variant="icon" size="sm" />
                Add to Gmail – It’s Free
                <span aria-hidden="true">→</span>
              </a>
              <a href="#features" className="lp-btn ghost">
                <span className="lp-play" aria-hidden="true">▶</span> See How It Works
              </a>
            </div>
          </div>
          <HeroVisual />
        </div>
      </section>

      <section className="lp-section lp-reveal" id="features">
        <div className="lp-shell">
          <div className="lp-tabs">
            {FEATURE_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={`lp-tab${tab === t.id ? ' on' : ''}`}
                onClick={() => setTab(t.id)}
              >
                <span className="lp-tab-ico" aria-hidden="true">{t.icon}</span>
                {t.label}
              </button>
            ))}
          </div>

          <div className="lp-feature-split">
            <div>
              <h2>{detail.title}</h2>
              <p className="lp-section-lead left">{detail.body}</p>
              <ul className="lp-bullets">
                {detail.bullets.map((b) => (
                  <li key={b}>{b}</li>
                ))}
              </ul>
            </div>
            <FeatureVisual />
          </div>
        </div>
      </section>

      <section className="lp-section lp-band lp-reveal">
        <div className="lp-shell lp-center">
          <h2>More than just email tracking.</h2>
          <div className="lp-more">
            {MORE.map((m) => (
              <article key={m.title}>
                <span className="lp-more-ico" aria-hidden="true">{m.icon}</span>
                <h3>{m.title}</h3>
                <p>{m.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-section lp-reveal" id="pricing">
        <div className="lp-shell lp-center">
          <h2>Choose the plan that fits your needs.</h2>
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
                    ${price.toFixed(price % 1 ? 2 : 0)} <span>USD/month</span>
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

      <section className="lp-section lp-reveal">
        <div className="lp-shell lp-center">
          <h2>Loved by professionals worldwide.</h2>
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
          <div className="lp-cta-illo" aria-hidden="true">✉✓</div>
          <h2>Make Gmail more powerful with MailPulse.</h2>
          <a href={START} className="lp-btn light" onClick={go(START)}>Add to Gmail – It’s Free</a>
        </div>
      </section>

      <footer className="lp-foot">
        <div className="lp-shell lp-foot-grid">
          <div className="lp-foot-brand-col">
            <a href="/" className="lp-brand" onClick={go('/')}>
              <BrandLogo variant="icon" size="md" />
              <span className="lp-wordmark light"><span>Mail</span><span className="pulse">Pulse</span></span>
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
            <h4>Stay in the Loop</h4>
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
        <div className="lp-waves" aria-hidden="true" />
      </footer>
    </div>
  )
}
