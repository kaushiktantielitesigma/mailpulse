import { useCallback, useState } from 'react'
import { fetchContacts } from '../services/api.js'
import { useDebounced, usePolling } from '../hooks.js'
import Avatar from '../components/Avatar.jsx'
import { fmtDateTime, timeAgo } from '../utils.js'

const FILTERS = [
  ['', 'All contacts'],
  ['opened', 'Recently opened'],
  ['unopened', 'Never opened'],
]

/** "kaushiktanti96@gmail.com" -> "kaushiktanti96" for the avatar / primary line. */
const localPart = (email) => {
  const s = String(email || '')
  const i = s.indexOf('@')
  return i > 0 ? s.slice(0, i) : s
}

function OpenRate({ opened, sent }) {
  if (!sent) return <span className="muted">—</span>
  const pct = Math.round((opened / sent) * 100)
  return (
    <div className="open-rate" title={`${opened} of ${sent} opened`}>
      <span className="open-rate-bar" aria-hidden="true">
        <i style={{ width: `${Math.min(100, pct)}%` }} />
      </span>
      <span className="open-rate-pct">{pct}%</span>
    </div>
  )
}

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

  const setFilterTab = (v) => {
    setFilter(v)
    setPage(1)
    setLoading(true)
  }

  return (
    <div className="card contacts-card">
      <div className="toolbar contacts-toolbar">
        <input
          className="search"
          type="search"
          placeholder="Search contacts…"
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1) }}
          aria-label="Search contacts"
        />
        <div className="tabs" role="tablist" aria-label="Contact filters">
          {FILTERS.map(([v, label]) => (
            <button
              key={v || 'all'}
              type="button"
              role="tab"
              aria-selected={filter === v}
              className={filter === v ? 'active' : ''}
              onClick={() => setFilterTab(v)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <div className="error">{error}</div>}

      <div className="tablewrap">
        <table className="contacts-table">
          <thead>
            <tr>
              <th>Contact</th>
              <th className="num">Sent</th>
              <th className="num">Opened</th>
              <th className="rate">Open rate</th>
              <th>Last contacted</th>
              <th>Last open</th>
            </tr>
          </thead>
          <tbody>
            {loading && [0, 1, 2, 3, 4].map((i) => (
              <tr key={`sk${i}`} aria-hidden="true">
                {[0, 1, 2, 3, 4, 5].map((c) => (
                  <td key={c}><div className="skel" /></td>
                ))}
              </tr>
            ))}
            {!loading && data.items.length === 0 && (
              <tr>
                <td colSpan="6" className="empty">
                  {q || filter
                    ? 'No contacts match this search or filter.'
                    : 'No contacts yet. They appear automatically when you send tracked emails.'}
                </td>
              </tr>
            )}
            {!loading && data.items.map((c) => {
              const name = localPart(c.email)
              return (
                <tr key={c.email}>
                  <td>
                    <div className="contact contact-stack">
                      <Avatar name={c.email} size={32} />
                      <span className="recip-stack">
                        <span className="ellipsis contact-name" title={c.email}>{name}</span>
                        <span className="ellipsis muted small" title={c.email}>{c.email}</span>
                      </span>
                    </div>
                  </td>
                  <td className="num">{c.emailsSent}</td>
                  <td className="num">
                    {c.emailsOpened > 0 ? <b className="opens-n">{c.emailsOpened}</b> : 0}
                  </td>
                  <td className="rate">
                    <OpenRate opened={c.emailsOpened} sent={c.emailsSent} />
                  </td>
                  <td title={fmtDateTime(c.lastContactedAt)}>{timeAgo(c.lastContactedAt)}</td>
                  <td title={c.lastOpenedAt ? fmtDateTime(c.lastOpenedAt) : ''}>
                    {c.lastOpenedAt ? timeAgo(c.lastOpenedAt) : <span className="muted">—</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <div className="pager">
        <span className="muted small">{data.total} contact{data.total === 1 ? '' : 's'}</span>
        <div className="pager-btns">
          <button type="button" className="btn ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
          <span className="muted small">Page {data.page} of {data.totalPages}</span>
          <button type="button" className="btn ghost" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>Next</button>
        </div>
      </div>

      <p className="note contacts-note">
        Contacts come from emails you tracked. For group emails, opens count per person only when each recipient got their
        own copy (Gmail sending permission at sign-in). Shared-pixel group emails stay in the totals as sent, but not as
        that contact’s opens.
      </p>
    </div>
  )
}
