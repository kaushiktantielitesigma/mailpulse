import { useEffect, useRef, useState } from 'react'
import { DASHBOARD_URL } from '../../shared/api.js'
import { timeAgo } from '../../shared/format.js'
import Logo from '../../shared/Logo.jsx'
import { markSeen, refresh, subscribe } from '../overviewClient.js'
import OpenLine, { ClickLine } from '../../shared/OpenLine.jsx'
import NotificationSettings from './NotificationSettings.jsx'

const who = (item) => item.recipientName || item.recipient?.split(',')[0]?.trim() || 'Someone'
const initial = (item) => who(item).replace(/[^a-z0-9]/gi, '').charAt(0).toUpperCase() || '?'

function useOverview() {
  const [state, setState] = useState({ loaded: false, data: null, error: null, code: null })
  useEffect(() => subscribe(setState), [])
  return state
}

export default function Widget() {
  const { loaded, data, error, code } = useOverview()
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState(null)
  const [hidden, setHidden] = useState(false)
  const [showToast, setShowToast] = useState(true)
  const [trackByDefault, setTrackByDefault] = useState(true)
  const [seenAt, setSeenAt] = useState(0)
  const [prefsOpen, setPrefsOpen] = useState(false)
  const [welcome, setWelcome] = useState(false)
  const previous = useRef(null) // last known openCount per tracked email
  const toasted = useRef(new Set()) // open:/click: ids already toasted this session

  // settings
  useEffect(() => {
    chrome.storage.local.get(['showWidget', 'trackByDefault', 'showGmailToast', 'seenAt', 'welcome']).then((d) => {
      setHidden(d.showWidget === false)
      setTrackByDefault(d.trackByDefault !== false)
      setShowToast(d.showGmailToast !== false)
      setSeenAt(d.seenAt || 0)
      if (d.welcome) { // just finished onboarding: welcome + notification setup, once
        setWelcome(true)
        setPrefsOpen(true)
      }
    })
    const onChange = (changes, area) => {
      if (area !== 'local') return
      if (changes.showWidget) setHidden(changes.showWidget.newValue === false)
      if (changes.trackByDefault) setTrackByDefault(changes.trackByDefault.newValue !== false)
      if (changes.showGmailToast) setShowToast(changes.showGmailToast.newValue !== false)
      if (changes.seenAt) setSeenAt(changes.seenAt.newValue || 0)
      if (changes.welcome?.newValue) { setWelcome(true); setPrefsOpen(true) }
    }
    chrome.storage.onChanged.addListener(onChange)
    return () => chrome.storage.onChanged.removeListener(onChange)
  }, [])

  // Toast only on first open / first click. Re-opens must not toast again.
  useEffect(() => {
    if (!data) return
    const all = [...data.recent, ...data.activity, ...(data.clicks || [])]
    const counts = {
      opens: Object.fromEntries(all.map((e) => [e.id, e.openCount])),
      clicks: Object.fromEntries(all.map((e) => [e.id, e.clickCount ?? 0])),
    }

    if (!previous.current) {
      // Baseline: already-opened emails are marked toasted so they never toast "late".
      for (const e of all) {
        if (e.openCount > 0) toasted.current.add(`open:${e.id}`)
        if ((e.clickCount ?? 0) > 0) toasted.current.add(`click:${e.id}`)
      }
      previous.current = counts
      return
    }

    let fresh = null
    for (const e of all) {
      const prevOpen = previous.current.opens[e.id] ?? 0
      const key = `open:${e.id}`
      if (prevOpen === 0 && e.openCount > 0 && !toasted.current.has(key)) {
        toasted.current.add(key)
        fresh = { ...e, toastKind: 'open' }
        break
      }
    }
    if (!fresh) {
      for (const e of all) {
        const prevClick = previous.current.clicks[e.id] ?? 0
        const key = `click:${e.id}`
        if (prevClick === 0 && (e.clickCount ?? 0) > 0 && !toasted.current.has(key)) {
          toasted.current.add(key)
          fresh = { ...e, toastKind: 'click' }
          break
        }
      }
    }
    if (fresh) {
      setToast(fresh)
      setTimeout(() => setToast((t) => (t?.id === fresh.id ? null : t)), 9000)
    }
    previous.current = counts
  }, [data])

  const unseen = data
    ? data.activity.filter((a) => a.lastOpenedAt && new Date(a.lastOpenedAt).getTime() > seenAt).length
    : 0

  const toggleOpen = () => {
    const next = !open
    setOpen(next)
    setToast(null)
    if (next) {
      refresh(true)
      markSeen()
      setSeenAt(Date.now())
    }
  }

  const setDefault = (v) => {
    setTrackByDefault(v)
    chrome.storage.local.set({ trackByDefault: v })
  }

  const closePrefs = () => {
    setPrefsOpen(false)
    if (welcome) {
      setWelcome(false)
      chrome.storage.local.remove('welcome') // show the welcome only once
    }
  }

  // The welcome/notification modal is shown even if the floating button is hidden.
  const toastEl = showToast && !open && toast ? (
    <div className="toast" onClick={hidden ? undefined : toggleOpen}>
      <div className="avatar">{initial(toast)}</div>
      <div>
        <div className="tt">{toast.toastKind === 'click' ? 'Link clicked' : 'Open detected'}</div>
        <div className="tb">{toast.toastKind === 'click' ? <ClickLine item={toast} maybe /> : <OpenLine item={toast} maybe />}</div>
        <div className="ts">{toast.subject || '(no subject)'}</div>
      </div>
    </div>
  ) : null

  if (hidden) {
    return (
      <>
        {prefsOpen && <NotificationSettings welcome={welcome} onClose={closePrefs} />}
        {toastEl}
      </>
    )
  }

  const stats = data?.stats
  const signedOut = code === 'NOT_SIGNED_IN'

  return (
    <div className="root">
      {open && (
        <div className="panel" role="dialog" aria-label="MailPulse">
          <div className="head">
            <div className="title">
              <Logo width={28} /> MailPulse
              <span className={`dot ${error && !signedOut ? 'off' : ''}`} title={error ? 'Cannot reach server' : 'Connected'} />
            </div>
            <button className="btn" onClick={() => window.open(DASHBOARD_URL, '_blank')}>Open dashboard</button>
            <button className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">✕</button>
          </div>

          {signedOut && (
            <div className="msg warn">Sign in to start tracking: click the MailPulse icon in the Chrome toolbar.</div>
          )}
          {error && !signedOut && <div className="msg err">{error}</div>}

          {stats && (
            <div className="stats">
              <div className="stat"><b>{stats.total}</b><span>Tracked</span></div>
              <div className="stat green"><b>{stats.opened}</b><span>Opens detected</span></div>
              <div className="stat"><b>{stats.openRate}%</b><span>Open rate</span></div>
              <div className="stat"><b>{stats.totalClicks ?? 0}</b><span>Link clicks</span></div>
            </div>
          )}

          {!signedOut && <div className="section">Latest activity</div>}
          {!signedOut &&
            (data?.activity?.length ? (
              <ul className="list">
                {data.activity.map((a) => (
                  <li className="item" key={a.id}>
                    <div className="avatar">{initial(a)}</div>
                    <div>
                      <div className="who"><OpenLine item={a} /></div>
                      <div className="sub">{a.subject || '(no subject)'}</div>
                      <div className="meta">
                        {timeAgo(a.lastOpenedAt)}
                        {a.openCount > 1 ? ` · ${a.openCount} opens` : ''}
                        {a.clickCount > 0 ? ` · ${a.clickCount} click${a.clickCount > 1 ? 's' : ''}` : ''}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="empty">{loaded ? 'No opens detected yet.' : 'Loading…'}</div>
            ))}

          {!signedOut && data?.clicks?.length > 0 && (
            <>
              <div className="section">Latest link clicks</div>
              <ul className="list">
                {data.clicks.slice(0, 5).map((c) => (
                  <li className="item" key={c.id}>
                    <div className="avatar">{initial(c)}</div>
                    <div>
                      <div className="who"><ClickLine item={c} /></div>
                      <div className="sub">{c.subject || '(no subject)'}</div>
                      <div className="meta">{timeAgo(c.lastClickedAt)} · {c.clickCount} click{c.clickCount > 1 ? 's' : ''}</div>
                    </div>
                  </li>
                ))}
              </ul>
            </>
          )}

          <div className="foot">
            <label className="row">
              Track new emails by default
              <span className="switch">
                <input type="checkbox" checked={trackByDefault} onChange={(e) => setDefault(e.target.checked)} />
                <span className="slider" />
              </span>
            </label>
            <div className="note">
              “Open detected” is approximate: it means the email’s tracking image was requested. Blocked images, caching and scanners can cause missed or false opens.
            </div>
            <button className="btn ghost" onClick={() => setPrefsOpen(true)}>Notification settings</button>
            <button className="linkbtn" onClick={() => chrome.storage.local.set({ showWidget: false })}>
              Hide this button (turn back on in the extension popup)
            </button>
          </div>
        </div>
      )}

      {toastEl}

      <button className="launcher" onClick={toggleOpen} aria-label="MailPulse activity">
        <Logo width={34} rounded={false} />
        {unseen > 0 && !open && <span className="badge">{unseen > 9 ? '9+' : unseen}</span>}
      </button>

      {prefsOpen && <NotificationSettings welcome={welcome} onClose={closePrefs} />}
    </div>
  )
}
