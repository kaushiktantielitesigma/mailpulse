import { useCallback, useState } from 'react'
import { fetchActivity, fetchStats, fetchTracking } from '../services/api.js'
import { useDebounced, usePolling } from '../hooks.js'
import StatCards from '../components/StatCards.jsx'
import ActivityFeed from '../components/ActivityFeed.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import EmailDrawer from '../components/EmailDrawer.jsx'
import { fmtDateTime, timeAgo } from '../utils.js'

const POLL_MS = 20_000

export default function Emails({ onUnauthorized }) {
  const [stats, setStats] = useState(null)
  const [activity, setActivity] = useState([])
  const [data, setData] = useState({ items: [], page: 1, totalPages: 1, total: 0 })
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState('')
  const [sort, setSort] = useState('sentAt')
  const [search, setSearch] = useState('')
  const [selected, setSelected] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [updatedAt, setUpdatedAt] = useState(null)
  const q = useDebounced(search.trim())

  const load = useCallback(async () => {
    try {
      const [list, s, a] = await Promise.all([
        fetchTracking({ page, status, q, sort }),
        fetchStats(),
        fetchActivity(8),
      ])
      setData(list)
      setStats(s)
      setActivity(a.items)
      setError('')
      setUpdatedAt(new Date())
      // keep an open drawer in sync with fresh data
      setSelected((cur) => (cur ? list.items.find((i) => i.id === cur.id) || a.items.find((i) => i.id === cur.id) || cur : cur))
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [page, status, q, sort, onUnauthorized])

  usePolling(load, POLL_MS, [load])

  return (
    <>
      <StatCards stats={stats} />

      <div className="grid2">
        <div className="card">
          <div className="toolbar">
            <input
              className="search"
              type="search"
              placeholder="Search recipient or subject…"
              value={search}
              onChange={(e) => { setSearch(e.target.value); setPage(1) }}
            />
            <div className="tabs">
              {[['', 'All'], ['sent', 'Sent'], ['opened', 'Open detected']].map(([v, label]) => (
                <button key={v} className={status === v ? 'active' : ''} onClick={() => { setStatus(v); setPage(1) }}>
                  {label}
                </button>
              ))}
            </div>
            <select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1) }} aria-label="Sort">
              <option value="sentAt">Newest sent</option>
              <option value="lastOpenedAt">Recently opened</option>
            </select>
          </div>

          {error && <div className="error">{error}</div>}

          <div className="tablewrap">
            <table className="emails-table">
              <thead>
                <tr><th>Recipient</th><th>Subject</th><th>Status</th><th>First open detected</th><th className="num">Opens</th></tr>
              </thead>
              <tbody>
                {loading && <tr><td colSpan="5" className="empty">Loading…</td></tr>}
                {!loading && data.items.length === 0 && (
                  <tr><td colSpan="5" className="empty">
                    {q || status ? 'No emails match your filters.' : 'No tracked emails yet. Send one from Gmail with the MailPulse extension.'}
                  </td></tr>
                )}
                {data.items.map((t) => (
                  <tr key={t.id} className="clickable" onClick={() => setSelected(t)}>
                    <td className="ellipsis" title={t.recipient}>{t.recipient || '—'}</td>
                    <td className="ellipsis" title={t.subject}>{t.subject || '(no subject)'}</td>
                    <td><StatusBadge status={t.status} /></td>
                    <td title={t.firstOpenedAt ? fmtDateTime(t.firstOpenedAt) : ''}>
                      {t.firstOpenedAt ? fmtDateTime(t.firstOpenedAt) : <span className="muted">—</span>}
                      {t.firstOpenedAt && <div className="muted small">{timeAgo(t.firstOpenedAt)}</div>}
                    </td>
                    <td className="num">{t.openCount || 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="pager">
            <span className="muted small">
              {data.total} email{data.total === 1 ? '' : 's'}
              {updatedAt && ` · updated ${updatedAt.toLocaleTimeString()} · auto-refresh ${POLL_MS / 1000}s`}
            </span>
            <div className="pager-btns">
              <button className="btn ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span className="muted small">Page {data.page} of {data.totalPages}</span>
              <button className="btn ghost" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          </div>
        </div>

        <ActivityFeed items={activity} onSelect={setSelected} />
      </div>

      {selected && (
        <EmailDrawer
          email={selected}
          onClose={() => setSelected(null)}
          onDeleted={() => { setSelected(null); load() }}
        />
      )}
    </>
  )
}
