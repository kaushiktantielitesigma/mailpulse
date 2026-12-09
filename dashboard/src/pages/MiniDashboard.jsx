import { useCallback, useState } from 'react'
import { fetchActivity, fetchStats, fetchTracking } from '../services/api.js'
import { usePolling } from '../hooks.js'
import StatCards from '../components/StatCards.jsx'
import ActivityFeed from '../components/ActivityFeed.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { timeAgo } from '../utils.js'
import BrandLogo from '../components/BrandLogo.jsx'

const POLL_MS = 15_000

/** Small demo view: open activity only. The full Emails/Contacts dashboard stays hidden. */
export default function MiniDashboard({ email, onLogout }) {
  const [stats, setStats] = useState(null)
  const [activity, setActivity] = useState([])
  const [emails, setEmails] = useState([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const [s, a, list] = await Promise.all([
        fetchStats(),
        fetchActivity(8),
        fetchTracking({ page: 1, limit: 8, sort: 'sentAt' }),
      ])
      setStats(s)
      setActivity(a.items || [])
      setEmails(list.items || [])
      setError('')
    } catch (err) {
      if (err.status === 401) return onLogout()
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [onLogout])

  usePolling(load, POLL_MS, [load])

  return (
    <div className="mini">
      <header className="mini-top">
        <div className="brand"><BrandLogo variant="full" size="sm" /></div>
        <div className="mini-user">
          <span className="muted small ellipsis" title={email}>{email}</span>
          <button className="link" onClick={onLogout}>Sign out</button>
        </div>
      </header>

      {error && <div className="error">{error}</div>}
      <StatCards stats={stats} />

      <div className="grid2">
        <div className="card">
          <h3>Recent emails {loading && <span className="muted small"> · loading…</span>}</h3>
          {emails.length === 0 && !loading && <div className="empty small">No tracked emails yet. Send one from Gmail.</div>}
          <ul className="mini-list">
            {emails.map((e) => (
              <li key={e.id}>
                <StatusBadge status={e.status} />
                <div className="grow">
                  <div className="ellipsis">{e.subject || '(no subject)'}</div>
                  <div className="muted small ellipsis">{e.recipientName || e.recipient || '—'}</div>
                </div>
                <div className="muted small right">
                  {e.openCount > 0
                    ? `${e.openCount} open${e.openCount > 1 ? 's' : ''} · ${timeAgo(e.lastOpenedAt)}`
                    : 'No open yet'}
                </div>
              </li>
            ))}
          </ul>
        </div>
        <ActivityFeed items={activity} />
      </div>

      <p className="note">
        “Open detected” means the tracking image was requested. It is an approximate signal: images can be blocked, cached or preloaded by mail clients and scanners.
      </p>
    </div>
  )
}
