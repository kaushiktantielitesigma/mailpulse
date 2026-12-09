import { useEffect, useState } from 'react'
import { DASHBOARD_URL, clearAuth, getAuth, getOverview } from '../shared/api.js'
import { timeAgo } from '../shared/format.js'
import Logo from '../shared/Logo.jsx'
import OpenLine from '../shared/OpenLine.jsx'

const ONBOARDING_URL = `${DASHBOARD_URL}/getting-started?source=extension`

export default function App() {
  const [auth, setAuthState] = useState(undefined) // undefined = loading
  const [overview, setOverview] = useState(null)
  const [overviewError, setOverviewError] = useState('')
  const [settings, setSettings] = useState({ trackByDefault: true, showWidget: true })

  useEffect(() => {
    getAuth().then((a) => setAuthState(a))
    chrome.storage.local.get(['trackByDefault', 'showWidget']).then((d) =>
      setSettings({ trackByDefault: d.trackByDefault !== false, showWidget: d.showWidget !== false }),
    )
    // Signing in on the dashboard (onboarding) updates this popup live.
    const onChange = (changes, area) => area === 'local' && changes.auth && setAuthState(changes.auth.newValue || null)
    chrome.storage.onChanged.addListener(onChange)
    return () => chrome.storage.onChanged.removeListener(onChange)
  }, [])

  useEffect(() => {
    if (!auth) return
    getOverview()
      .then((o) => {
        setOverview(o)
        setOverviewError('')
        chrome.runtime.sendMessage({ type: 'MARK_SEEN' }) // clears the toolbar badge
      })
      .catch((e) => setOverviewError(e.message))
  }, [auth])

  const openTab = (url) => chrome.tabs.create({ url })

  const logout = async () => {
    await clearAuth()
    setOverview(null)
    setAuthState(null)
  }

  const setSetting = (key, value) => {
    setSettings((s) => ({ ...s, [key]: value }))
    chrome.storage.local.set({ [key]: value })
  }

  if (auth === undefined) return <div className="app">Loading…</div>
  const stats = overview?.stats

  return (
    <div className="app">
      <div className="top">
        <h1>
          <Logo width={32} className="logo-img" />
          MailPulse
        </h1>
        {auth && (
          <button className="btn small" onClick={() => openTab(DASHBOARD_URL)}>
            Open dashboard
          </button>
        )}
      </div>

      <div className="body">
        {!auth ? (
          <div className="signin-card">
            <Logo width={48} />
            <b>Sign in required</b>
            <p className="muted">MailPulse is installed, but you need to connect Gmail to start tracking your emails.</p>
            <button className="btn black" onClick={() => openTab(ONBOARDING_URL)}>Connect Gmail</button>
          </div>
        ) : (
          <>
            {overviewError && <div className="error">{overviewError}</div>}

            {stats && (
              <div className="stats">
                <div><b>{stats.total}</b><span>Tracked</span></div>
                <div className="accent"><b>{stats.opened}</b><span>Opens detected</span></div>
                <div><b>{stats.openRate}%</b><span>Open rate</span></div>
                <div><b>{stats.totalClicks ?? 0}</b><span>Link clicks</span></div>
              </div>
            )}

            <div className="section">Latest activity</div>
            <ul className="activity">
              {overview && overview.activity.length === 0 && <li className="empty">No opens detected yet.</li>}
              {overview?.activity.slice(0, 5).map((a) => (
                <li key={a.id}>
                  <span className="avatar">{(a.recipientName || a.recipient || '?').replace(/[^a-z0-9]/gi, '').charAt(0).toUpperCase() || '?'}</span>
                  <div className="grow">
                    <div className="line"><OpenLine item={a} /></div>
                    <div className="sub">{a.subject || '(no subject)'} · {timeAgo(a.lastOpenedAt)}{a.openCount > 1 ? ` · ${a.openCount} opens` : ''}{a.clickCount > 0 ? ` · ${a.clickCount} click${a.clickCount > 1 ? 's' : ''}` : ''}</div>
                  </div>
                </li>
              ))}
            </ul>

            <div className="settings">
              <label className="row">Track new emails by default
                <span className="switch"><input type="checkbox" checked={settings.trackByDefault} onChange={(e) => setSetting('trackByDefault', e.target.checked)} /><span className="slider" /></span>
              </label>
              <label className="row">Show MailPulse button in Gmail
                <span className="switch"><input type="checkbox" checked={settings.showWidget} onChange={(e) => setSetting('showWidget', e.target.checked)} /><span className="slider" /></span>
              </label>
            </div>

            <p className="muted small">Signed in as <b>{auth.email}</b> · <button className="link inline" onClick={logout}>Sign out</button></p>
          </>
        )}

        <p className="note">
          “Open detected” means the email’s tracking image was requested. It is an approximate signal, not proof that a person read the email: images can be blocked, cached or preloaded by mail clients and scanners. MailPulse never adds a promotional signature to your emails.
        </p>
      </div>
    </div>
  )
}
