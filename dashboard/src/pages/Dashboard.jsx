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

/** Material Symbols (filled), same viewBox so every sidebar icon lines up. */
const NavSvg = ({ d }) => (
  <svg xmlns="http://www.w3.org/2000/svg" height="20" width="20" viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true">
    <path d={d} />
  </svg>
)
const Ico = {
  activity: () => (
    <NavSvg d="M300-160q-58 0-99-41t-41-99q0-58 41-99t99-41h440q58 0 99 41t41 99q0 58-41 99t-99 41H300Zm0-80h440q25 0 42.5-17.5T800-300q0-25-17.5-42.5T740-360H300q-25 0-42.5 17.5T240-300q0 25 17.5 42.5T300-240Zm-80-280q-58 0-99-41t-41-99q0-58 41-99t99-41h440q58 0 99 41t41 99q0 58-41 99t-99 41H220Zm0-80h440q25 0 42.5-17.5T720-660q0-25-17.5-42.5T660-720H220q-25 0-42.5 17.5T160-660q0 25 17.5 42.5T220-600Zm300 300Zm-80-360Z" />
  ),
  emails: () => (
    <NavSvg d="M160-160q-33 0-56.5-23.5T80-240v-480q0-33 23.5-56.5T160-800h640q33 0 56.5 23.5T880-720v480q0 33-23.5 56.5T800-160H160Zm320-280L160-640v400h640v-400L480-440Zm0-80 320-200H160l320 200ZM160-640v-80 480-400Z" />
  ),
  links: () => (
    <NavSvg d="M440-280H280q-83 0-141.5-58.5T80-480q0-83 58.5-141.5T280-680h160v80H280q-50 0-85 35t-35 85q0 50 35 85t85 35h160v80ZM320-440v-80h320v80H320Zm200 160v-80h160q50 0 85-35t35-85q0-50-35-85t-85-35H520v-80h160q83 0 141.5 58.5T880-480q0 83-58.5 141.5T680-280H520Z" />
  ),
  performance: () => (
    <NavSvg d="M120-120v-80l80-80v160h-80Zm160 0v-240l80-80v320h-80Zm160 0v-320l80 81v239h-80Zm160 0v-239l80-80v319h-80Zm160 0v-400l80-80v480h-80ZM120-380v-110l280-280 160 160 280-280v110L560-480 400-640 120-380Z" />
  ),
  contacts: () => (
    <NavSvg d="M40-160v-112q0-34 17.5-62.5T104-378q62-31 126-46.5T360-440q66 0 130 15.5T616-378q29 15 46.5 43.5T680-272v112H40Zm720 0v-120q0-44-24.5-84.5T666-450q51 6 96 20.5t84 35.5q36 20 55 53t19 72v119H760ZM360-480q-66 0-113-47t-47-113q0-66 47-113t113-47q66 0 113 47t47 113q0 66-47 113t-113 47Zm400-160q0 66-47 113t-113 47q-11 0-28-2.5t-28-5.5q27-32 41.5-71t14.5-81q0-42-14.5-81T544-792q14-5 28-7.5t28-2.5q66 0 113 47t47 113ZM120-240h480v-32q0-11-5.5-20T580-306q-54-27-109-40.5T360-360q-56 0-111 13.5T140-306q-9 5-14.5 14t-5.5 20v32Zm240-320q33 0 56.5-23.5T440-640q0-33-23.5-56.5T360-720q-33 0-56.5 23.5T280-640q0 33 23.5 56.5T360-560Zm0 320Zm0-400Z" />
  ),
  settings: () => (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  ),
}

// Every page (and every tab inside it) has its own URL, so a refresh stays where you were.
const NAV = [
  { id: 'activity', path: '/latest-activity', label: 'Latest activity', Icon: Ico.activity },
  { id: 'emails', path: '/email-tracking', label: 'Email tracking', Icon: Ico.emails },
  { id: 'links', path: '/link-tracking', label: 'Link tracking', Icon: Ico.links },
  { id: 'performance', path: '/my-performance', label: 'My performance', Icon: Ico.performance },
  { id: 'contacts', path: '/contacts', label: 'Contacts', Icon: Ico.contacts },
  { id: 'settings', path: '/settings', label: 'Settings', Icon: Ico.settings },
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
              <span className="nav-icon"><n.Icon /></span> {n.label}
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
