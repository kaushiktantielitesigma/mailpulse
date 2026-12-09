import { useCallback, useMemo, useState } from 'react'
import { fetchFeed, fetchInsights, fetchStats, fetchTracking, getAuth } from '../services/api.js'
import { usePolling } from '../hooks.js'
import { navigate } from '../router.js'
import Avatar from '../components/Avatar.jsx'
import { isProPlan } from '../plan.js'
import { dayLabel, displayName, emailDetailPath, fmtTime, recipientInfo, timeAgo } from '../utils.js'

const POLL_MS = 15_000
const shortUrl = (url) => {
  try {
    const u = new URL(url)
    const path = u.pathname === '/' ? '' : u.pathname
    const s = `${u.host.replace(/^www\./, '')}${path}`
    return s.length > 52 ? `${s.slice(0, 51)}…` : s
  } catch {
    return url
  }
}

function FreeGate() {
  return (
    <div className="link-gate-wrap">
      <div className="card link-gate-card">
        <div className="link-gate-hero">
          <div className="link-gate-ico" aria-hidden="true">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
              <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
            </svg>
          </div>
          <h2>Link tracking</h2>
          <p>
            See which links people click in your emails — who clicked, which URL, and when.
          </p>
          <ul className="link-gate-points">
            <li>Click counts per link</li>
            <li>Who clicked and when</li>
            <li>Top links across your sends</li>
          </ul>
          <button type="button" className="btn upgrade" onClick={() => navigate('/plans')}>
            Upgrade to Pro
          </button>
          <div className="muted small link-gate-note">Free keeps open detection. Pro unlocks link clicks.</div>
        </div>
      </div>
    </div>
  )
}

export default function LinkTracking({ onUnauthorized }) {
  const pro = isProPlan(getAuth()?.plan)
  const [clicks, setClicks] = useState([])
  const [emails, setEmails] = useState([])
  const [topLinks, setTopLinks] = useState([])
  const [stats, setStats] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!pro) {
      setLoading(false)
      return
    }
    try {
      const [feed, list, insights, s] = await Promise.all([
        fetchFeed({ type: 'clicks', limit: 40 }),
        fetchTracking({ page: 1, limit: 30, status: 'clicked', sort: 'sentAt' }),
        fetchInsights(),
        fetchStats(),
      ])
      setClicks(feed.items || [])
      setEmails(list.items || [])
      setTopLinks(insights.topLinks || [])
      setStats(s)
      setError('')
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [pro, onUnauthorized])

  usePolling(load, POLL_MS, [load])

  const groups = useMemo(() => {
    const out = []
    for (const it of clicks) {
      const label = dayLabel(it.at)
      const last = out[out.length - 1]
      if (last && last.label === label) last.items.push(it)
      else out.push({ label, items: [it] })
    }
    return out
  }, [clicks])

  if (!pro) return <FreeGate />

  return (
    <div className="link-module-grid">
      <div className="card">
        <div className="link-stats">
          <div className="link-stat">
            <div className="muted small">Emails with clicks</div>
            <b>{stats?.clicked ?? '–'}</b>
          </div>
          <div className="link-stat">
            <div className="muted small">Total clicks</div>
            <b>{stats?.totalClicks ?? '–'}</b>
          </div>
          <div className="link-stat">
            <div className="muted small">Click-through</div>
            <b>{stats?.clickRate != null ? `${stats.clickRate}%` : '–'}</b>
          </div>
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="link-module-cols">
        <div className="card">
          <h3 className="link-section-title">Recent clicks</h3>
          {loading && <div className="empty small">Loading…</div>}
          {!loading && clicks.length === 0 && (
            <div className="empty big">No link clicks yet. Send an email with a link and MailPulse on.</div>
          )}
          {groups.map((g) => (
            <section key={g.label}>
              <h4 className="day">{g.label}</h4>
              <ul className="act-list">
                {g.items.map((item) => {
                  const r = recipientInfo(item.recipient, item.recipientName)
                  const who = r.first || 'Someone'
                  return (
                    <li
                      key={`${item.trackingId}:${item.at}:${item.url}`}
                      className="act-row"
                      tabIndex={0}
                      onClick={() => navigate(emailDetailPath(item.trackingId, '/link-tracking'))}
                      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), navigate(emailDetailPath(item.trackingId, '/link-tracking')))}
                    >
                      <span className="act-ico click" aria-hidden="true">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M10 13a5 5 0 0 0 7.07 0l3-3a5 5 0 0 0-7.07-7.07l-1.5 1.5" />
                          <path d="M14 11a5 5 0 0 0-7.07 0l-3 3a5 5 0 0 0 7.07 7.07l1.5-1.5" />
                        </svg>
                      </span>
                      <Avatar name={who} size={32} />
                      <div className="grow">
                        <div><b>{who}</b> clicked a link</div>
                        <div className="muted small ellipsis">
                          {item.subject || '(no subject)'}
                          {item.url && <span className="link-chip" title={item.url}>{shortUrl(item.url)}</span>}
                        </div>
                      </div>
                      <div className="muted small right" title={new Date(item.at).toLocaleString()}>
                        {fmtTime(item.at)}
                        <div>{timeAgo(item.at)}</div>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>

        <div className="link-side">
          <div className="card">
            <h3 className="link-section-title">Top links</h3>
            {loading && <div className="empty small">Loading…</div>}
            {!loading && topLinks.length === 0 && <div className="empty small">No clicks in the last 30 days.</div>}
            <ul className="top-links">
              {topLinks.map((l) => (
                <li key={l.url}>
                  <a href={l.url} target="_blank" rel="noopener noreferrer" className="ellipsis" title={l.url}>{shortUrl(l.url)}</a>
                  <span className="muted small">{l.clicks}×</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="card">
            <h3 className="link-section-title">Emails with clicks</h3>
            {loading && <div className="empty small">Loading…</div>}
            {!loading && emails.length === 0 && <div className="empty small">None yet.</div>}
            <ul className="clicked-emails">
              {emails.map((t) => {
                const who = displayName(t) || t.recipient || 'Someone'
                return (
                  <li key={t.id} onClick={() => navigate(emailDetailPath(t.id, '/link-tracking'))}>
                    <Avatar name={who} size={28} />
                    <div className="grow">
                      <div className="ellipsis"><b>{who}</b></div>
                      <div className="muted small ellipsis">{t.subject || '(no subject)'}</div>
                    </div>
                    <div className="muted small right">
                      <b className="clickn">{t.clickCount || 0}</b>
                      <div>{timeAgo(t.lastClickedAt || t.sentAt)}</div>
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>
        </div>
      </div>
    </div>
  )
}
