import { useCallback, useState } from 'react'
import { fetchContacts } from '../services/api.js'
import { useDebounced, usePolling } from '../hooks.js'
import Avatar from '../components/Avatar.jsx'
import { timeAgo } from '../utils.js'

export default function Contacts({ onUnauthorized }) {
  const [data, setData] = useState({ items: [], page: 1, totalPages: 1, total: 0 })
  const [page, setPage] = useState(1)
  const [filter, setFilter] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const q = useDebounced(search.trim())

  const load = useCallback(async () => {
    try {
      setData(await fetchContacts({ page, q, filter }))
      setError('')
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [page, q, filter, onUnauthorized])

  usePolling(load, 30_000, [load])

  return (
    <div className="card">
      <div className="toolbar">
        <input className="search" type="search" placeholder="Search contacts…" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1) }} />
        <div className="tabs">
          {[['', 'All contacts'], ['opened', 'Recently opened'], ['unopened', 'Never opened']].map(([v, label]) => (
            <button key={v} className={filter === v ? 'active' : ''} onClick={() => { setFilter(v); setPage(1) }}>{label}</button>
          ))}
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="tablewrap">
        <table>
          <thead>
            <tr><th>Contact</th><th className="num">Emails sent</th><th className="num">Opens detected</th><th>Last contacted</th><th>Last open detected</th></tr>
          </thead>
          <tbody>
            {loading && <tr><td colSpan="5" className="empty">Loading…</td></tr>}
            {!loading && data.items.length === 0 && (
              <tr><td colSpan="5" className="empty">No contacts yet. They appear automatically when you send tracked emails.</td></tr>
            )}
            {data.items.map((c) => (
              <tr key={c.email}>
                <td><div className="contact"><Avatar name={c.email} /> <span className="ellipsis">{c.email}</span></div></td>
                <td className="num">{c.emailsSent}</td>
                <td className="num">{c.emailsOpened}</td>
                <td>{timeAgo(c.lastContactedAt)}</td>
                <td>{c.lastOpenedAt ? timeAgo(c.lastOpenedAt) : <span className="muted">—</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="pager">
        <span className="muted small">{data.total} contact{data.total === 1 ? '' : 's'}</span>
        <div className="pager-btns">
          <button className="btn ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span className="muted small">Page {data.page} of {data.totalPages}</span>
          <button className="btn ghost" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      </div>

      <p className="note">
        Contacts are built from the emails you tracked. When an email has several recipients, a shared pixel cannot tell who opened it, so its opens are only counted per contact when it was sent as one copy per recipient (connect Gmail in Settings).
      </p>
    </div>
  )
}
