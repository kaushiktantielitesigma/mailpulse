import { useEffect, useState } from 'react'
import { navigate, useLocation } from '../router.js'
import { fetchFeed, getAuth } from '../services/api.js'
import { usePolling } from '../hooks.js'
import { getSeenAt, markSeen } from '../seen.js'
import LatestActivity from './LatestActivity.jsx'
import EmailTracking from './EmailTracking.jsx'
import LinkTracking from './LinkTracking.jsx'
import EmailDetail from './EmailDetail.jsx'
import MyPerformance from './MyPerformance.jsx'
import Contacts from './Contacts.jsx'
import Settings from './Settings.jsx'
import Avatar from '../components/Avatar.jsx'
import BrandLogo from '../components/BrandLogo.jsx'
import { getUiPrefs } from '../uiPrefs.js'

// Every page (and every tab inside it) has its own URL, so a refresh stays where you were.
const NAV = [
  { id: 'activity', path: '/latest-activity', label: 'Latest activity', icon: '⚡' },
  { id: 'emails', path: '/email-tracking', label: 'Email tracking', icon: '✉' },
  { id: 'links', path: '/link-tracking', label: 'Link tracking', icon: '🔗' },
  { id: 'performance', path: '/my-performance', label: 'My performance', icon: '📈' },
  { id: 'contacts', path: '/contacts', label: 'Contacts', icon: '👥' },
  { id: 'settings', path: '/settings', label: 'Settings', icon: '⚙' },
]
const DEFAULT_PATH = '/latest-activity'
const ID_RE = /^[0-9a-f]{24}$/i

/** '/email-tracking/opened' -> { page: 'emails', tab: 'opened' }; unknown URLs -> null */
function parse(pathname) {
  const [a, b = '', c = ''] = pathname.split('/').filter(Boolean)
  if (a === 'emails' && ID_RE.test(b) && !c) return { page: 'detail', id: b }
  if (a === 'latest-activity' && ['', 'opens', 'clicks'].includes(b)) return { page: 'activity', tab: b || 'all' }
  if (a === 'email-tracking' && ['', 'opened', 'unopened', 'clicked'].includes(b)) return { page: 'emails', tab: b }
  if (a === 'link-tracking' && !b) return { page: 'links' }
  if (a === 'my-performance' && !b) return { page: 'performance' }
  if (a === 'contacts' && !b) return { page: 'contacts' }
  if (a === 'settings' && ['', 'gmail', 'notifications', 'account', 'plan'].includes(b)) return { page: 'settings', tab: b || 'gmail' }
  return null
}

export default function Dashboard({ email, onLogout }) {
  const { pathname, search } = useLocation()
  const route = parse(pathname)
  const fromParam = new URLSearchParams(search).get('from') || ''

  // Old click routes → Link tracking module; unknown URLs → Latest activity
  useEffect(() => {
    if (pathname === '/latest-activity/clicks' || pathname === '/email-tracking/clicked') {
      navigate('/link-tracking', { replace: true })
      return
    }
    if (!route) navigate(DEFAULT_PATH, { replace: true })
  }, [route, pathname])

  // Unseen opens -> sidebar badge + "(3) MailPulse" in the browser tab title
  const [opens, setOpens] = useState([])
  const [seenAt, setSeenAt] = useState(getSeenAt)
  const [ui, setUi] = useState(getUiPrefs)
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    const sync = () => setUi(getUiPrefs())
    window.addEventListener('mailpulse-ui', sync)
    return () => window.removeEventListener('mailpulse-ui', sync)
  }, [])

  useEffect(() => {
    if (!confirming) return
    const onKey = (e) => { if (e.key === 'Escape') setConfirming(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [confirming])
  usePolling(async () => {
    try {
      // opens and link clicks both count as "new activity"
      const [o, c] = await Promise.all([fetchFeed({ type: 'opens', limit: 50 }), fetchFeed({ type: 'clicks', limit: 50 })])
      setOpens([...o.items, ...c.items].map((i) => i.at))
    } catch (err) {
      if (err.status === 401) onLogout()
    }
  }, 15_000, [])
  const unreadCount = opens.filter((at) => new Date(at) > new Date(seenAt)).length

  // Looking at Latest activity for a few seconds counts as having seen the opens.
  const onActivity = route?.page === 'activity'
  useEffect(() => {
    if (!onActivity) return
    const t = setTimeout(() => setSeenAt(markSeen()), 4000)
    return () => clearTimeout(t)
  }, [onActivity, unreadCount])

  useEffect(() => {
    document.title = unreadCount > 0 ? `(${unreadCount >= 50 ? '50+' : unreadCount}) MailPulse` : 'MailPulse'
    return () => { document.title = 'MailPulse' }
  }, [unreadCount])

  if (!route) return null

  const current = route.page === 'detail'
    ? { label: 'Email details' }
    : NAV.find((n) => n.id === route.page)
  const navActive = route.page === 'detail'
    ? (fromParam.startsWith('/latest-activity') ? 'activity' : fromParam.startsWith('/link-tracking') ? 'links' : 'emails')
    : route.page
  const unread = unreadCount > 0 ? (unreadCount >= 50 ? '50+' : String(unreadCount)) : ''
  const go = (path) => (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return // let "open in new tab" work
    e.preventDefault()
    navigate(path)
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <BrandLogo variant="full" size="md" tone="dark" className="brand-sidebar-logo" />
        </div>
        <nav>
          {NAV.map((n) => (
            <a key={n.id} href={n.path} className={navActive === n.id ? 'active' : ''} aria-current={navActive === n.id ? 'page' : undefined} onClick={go(n.path)}>
              <span className="nav-icon">{n.icon}</span> {n.label}
              {n.id === 'activity' && unread && <span className="nav-badge" aria-label={`${unread} new opens or clicks`}>{unread}</span>}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="account">
            <div className="me"><Avatar name={email} size={32} /> <span className="ellipsis" title={email}>{email}</span></div>
            <button type="button" className="signout" onClick={() => (ui.confirmSignOut ? setConfirming(true) : onLogout())}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M10 7V6a2 2 0 0 1 2-2h7v16h-7a2 2 0 0 1-2-2v-1" />
                <path d="M4 12h11" />
                <path d="M8 8l-4 4 4 4" />
              </svg>
              Sign out
            </button>
          </div>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <div className="topbar-left">
            <h1>{current.label}</h1>
            {ui.showSignalNote && route.page !== 'settings' && route.page !== 'links' && (
              <p className="muted small topbar-note">
                “Open detected” is approximate — images can be blocked, cached, or preloaded.
              </p>
            )}
            {route.page === 'links' && (
              <p className="muted small topbar-note">
                Track which links get clicked in your emails. Included in Pro.
              </p>
            )}
          </div>
          <div className="topbar-right" aria-label="Plan">
            <a href="/plans" className="btn upgrade" onClick={go('/plans')} title="View plans and pricing">
              Plans &amp; pricing
            </a>
            <a
              href="/settings/plan"
              className="plan-pill"
              title="Your current plan — open Settings"
              onClick={go('/settings/plan')}
            >
              {(getAuth()?.plan || 'free') === 'free' ? 'Free' : getAuth()?.plan}
            </a>
          </div>
        </header>
        {route.page === 'activity' && <LatestActivity tab={route.tab} onUnauthorized={onLogout} />}
        {route.page === 'emails' && <EmailTracking tab={route.tab} onUnauthorized={onLogout} />}
        {route.page === 'links' && <LinkTracking onUnauthorized={onLogout} />}
        {route.page === 'detail' && <EmailDetail id={route.id} from={fromParam} onUnauthorized={onLogout} />}
        {route.page === 'performance' && <MyPerformance onUnauthorized={onLogout} />}
        {route.page === 'contacts' && <Contacts onUnauthorized={onLogout} />}
        {route.page === 'settings' && <Settings tab={route.tab} />}
      </main>

      {confirming && (
        <div className="scrim" onClick={() => setConfirming(false)}>
          <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="signout-title" onClick={(e) => e.stopPropagation()}>
            <h3 id="signout-title">Sign out of MailPulse?</h3>
            <p>This browser and the extension will both be signed out. You can sign in again at any time.</p>
            <div className="dialog-actions">
              <button type="button" className="btn ghost" onClick={() => setConfirming(false)}>Cancel</button>
              <button type="button" className="btn danger" onClick={onLogout}>Sign out</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
