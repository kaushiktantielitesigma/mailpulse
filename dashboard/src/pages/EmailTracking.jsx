import { useCallback, useEffect, useRef, useState } from 'react'
import { deleteTracking, fetchGroup, fetchStats, fetchTracking, getAuth, markSenderView } from '../services/api.js'
import { useDebounced, usePolling } from '../hooks.js'
import { navigate, useLocation } from '../router.js'
import Avatar from '../components/Avatar.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { PermissionIcon } from '../components/GmailPermissionNote.jsx'
import { isProPlan } from '../plan.js'
import { collapseGroupEmails, displayName, downloadCsv, emailDetailPath, fmtDateTime, gmailOpenUrl, mergeGroupIntoRow, plusOthers, recipientInfo, timeAgo } from '../utils.js'

const POLL_MS = 20_000
const TABS = [
  ['', 'All emails', 'total'],
  ['opened', 'Opened emails', 'opened'],
  ['sent', 'Unopened emails', 'unopened'],
]

function RowMenu({ onView, onCopy, onOpenGmail, onDelete }) {
  const [open, setOpen] = useState(false)
  const ref = useRef(null)
  useEffect(() => {
    if (!open) return
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false) }
    const esc = (e) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc) }
  }, [open])
  const act = (fn) => () => { setOpen(false); fn() }
  return (
    <div className="menu" ref={ref} onClick={(e) => e.stopPropagation()}>
      <button className="icon-btn dots" aria-label="Actions" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((v) => !v)}>⋮</button>
      {open && (
        <div className="menu-pop" role="menu">
          <button role="menuitem" onClick={act(onView)}>View timeline</button>
          <button role="menuitem" onClick={act(onOpenGmail)}>Open in Gmail</button>
          <button role="menuitem" onClick={act(onCopy)}>Copy recipient</button>
          <button role="menuitem" className="danger-text" onClick={act(onDelete)}>Delete record</button>
        </div>
      )}
    </div>
  )
}

// URL segment -> API status filter
const SEGMENTS = { '': '', opened: 'opened', unopened: 'sent' }
const pathFor = (status) => (status === 'opened' ? '/email-tracking/opened' : status === 'sent' ? '/email-tracking/unopened' : '/email-tracking')

export default function EmailTracking({ tab = '', onUnauthorized }) {
  const pro = isProPlan(getAuth()?.plan)
  const status = SEGMENTS[tab] ?? ''
  const [stats, setStats] = useState(null)
  const [data, setData] = useState({ items: [], page: 1, totalPages: 1, total: 0 })
  // page / sort / search live in the URL (?page=2&sort=lastOpenedAt&q=invoice) so refresh and shared links keep them
  const { search: queryString } = useLocation()
  const params = new URLSearchParams(queryString)
  const page = Math.max(1, parseInt(params.get('page'), 10) || 1)
  const sort = params.get('sort') === 'lastOpenedAt' ? 'lastOpenedAt' : 'sentAt'
  const setParams = (patch) => {
    const next = new URLSearchParams(window.location.search)
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k))
    const s = next.toString()
    navigate(`${window.location.pathname}${s ? `?${s}` : ''}`, { replace: true })
  }
  const setPage = (p) => setParams({ page: typeof p === 'function' ? p(page) : p > 1 ? String(p) : '' })
  const setSort = (v) => setParams({ sort: v === 'lastOpenedAt' ? v : '', page: '' })
  const [search, setSearch] = useState(params.get('q') || '')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [exporting, setExporting] = useState(false)
  const [updatedAt, setUpdatedAt] = useState(null)
  const q = useDebounced(search.trim())
  const listFrom = `${pathFor(status)}${queryString || ''}`

  const [rows, setRows] = useState([])

  const openDetail = (t) => navigate(emailDetailPath(t.id, listFrom))

  const load = useCallback(async () => {
    try {
      const [list, s] = await Promise.all([fetchTracking({ page, status, q, sort }), fetchStats()])
      setData(list)
      setStats(s)
      const collapsed = collapseGroupEmails(list.items)
      setRows(collapsed)
      setError('')
      setUpdatedAt(new Date())
      // Fill missing To/CC when pagination only returned part of a group.
      const gids = [...new Set(collapsed.filter((r) => r.groupId).map((r) => r.groupId))]
      if (gids.length) {
        const payloads = await Promise.all(gids.map((id) => fetchGroup(id).catch(() => null)))
        setRows((cur) => cur.map((row) => {
          if (!row.groupId) return row
          const payload = payloads[gids.indexOf(row.groupId)]
          return payload ? mergeGroupIntoRow(row, payload) : row
        }))
      }
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [page, status, q, sort, onUnauthorized])

  usePolling(load, POLL_MS, [load])

  const flash = (msg) => { setNotice(msg); setTimeout(() => setNotice(''), 2500) }

  const exportCsv = async () => {
    setExporting(true)
    setError('')
    try {
      const rows = []
      let p = 1
      let totalPages = 1
      do {
        const r = await fetchTracking({ page: p, limit: 100, status, q, sort })
        rows.push(...r.items)
        totalPages = r.totalPages
        p += 1
      } while (p <= totalPages && p <= 50)
      downloadCsv(`mailpulse-${TABS.find((t) => t[0] === status)[2]}-${new Date().toISOString().slice(0, 10)}.csv`, [
        ['Recipient', 'Subject', 'Status', 'Sent at', 'First open detected', 'Last open detected', 'Open signals', 'Link clicks', 'Last click'],
        ...rows.map((t) => [
          t.recipient,
          t.subject,
          t.status === 'opened' ? 'Opened' : 'Not opened',
          t.sentAt ? new Date(t.sentAt).toISOString() : '',
          t.firstOpenedAt ? new Date(t.firstOpenedAt).toISOString() : '',
          t.lastOpenedAt ? new Date(t.lastOpenedAt).toISOString() : '',
          t.openCount || 0,
          t.clickCount || 0,
          t.lastClickedAt ? new Date(t.lastClickedAt).toISOString() : '',
        ]),
      ])
      flash(`Downloaded ${rows.length} email${rows.length === 1 ? '' : 's'}`)
    } catch (err) {
      if (err.status === 401) return onUnauthorized()
      setError(err.message)
    } finally {
      setExporting(false)
    }
  }

  const copy = async (text) => {
    try { await navigator.clipboard.writeText(text); flash('Copied') } catch { flash('Could not copy') }
  }

  const remove = async (t) => {
    if (!window.confirm('Delete this record and its open history?')) return
    try { await deleteTracking(t.id); load() } catch (err) { setError(err.message) }
  }

  // keep the typed search in the URL (debounced); changing the text goes back to page 1
  useEffect(() => {
    if (q !== (new URLSearchParams(window.location.search).get('q') || '')) setParams({ q, page: '' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q])
  useEffect(() => { setLoading(true) }, [status])
  // switching tab keeps your search and sort, but returns to page 1
  const switchTab = (v) => {
    const keep = new URLSearchParams()
    if (search.trim()) keep.set('q', search.trim())
    if (sort === 'lastOpenedAt') keep.set('sort', sort)
    const s = keep.toString()
    navigate(`${pathFor(v)}${s ? `?${s}` : ''}`)
  }

  return (
    <>
      <div className="card">
        <div className="tab-head">
          <div className="utabs" role="tablist">
            {TABS.map(([v, label, key]) => (
              <button
                key={v}
                role="tab"
                aria-selected={status === v}
                className={status === v ? 'active' : ''}
                onClick={() => switchTab(v)}
              >
                {label}
                <span className="count">{stats ? stats[key] ?? 0 : '–'}</span>
              </button>
            ))}
          </div>
          <button className="btn ghost" onClick={exportCsv} disabled={exporting || data.total === 0}>
            {exporting ? 'Preparing…' : '⤓ Download CSV'}
          </button>
        </div>

        <div className="toolbar">
          <input
            className="search"
            type="search"
            placeholder="Search recipient or subject…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort">
            <option value="sentAt">Newest sent</option>
            <option value="lastOpenedAt">Recently opened</option>
          </select>
        </div>

        {error && <div className="error">{error}</div>}
        {notice && <div className="toast-inline">{notice}</div>}

        <div className="tablewrap">
          <table className="emails-table">
            <thead>
              <tr>
                <th>Recipient</th>
                <th>Subject</th>
                <th>Status</th>
                <th>Sent</th>
                {pro && <th>First open</th>}
                {pro && <th className="num">Opens</th>}
                {pro && <th className="num">Clicks</th>}
                <th className="act" />
              </tr>
            </thead>
            <tbody>
              {loading && [0, 1, 2, 3, 4].map((i) => (
                <tr key={`sk${i}`} aria-hidden="true">
                  {[0, 1, 2, 3, 4, ...(pro ? [5, 6, 7] : [5])].map((c) => <td key={c}><div className="skel" /></td>)}
                </tr>
              ))}
              {!loading && data.items.length === 0 && (
                <tr><td colSpan={pro ? 8 : 5} className="empty">
                  {q
                    ? 'No emails match your search.'
                    : status === 'opened'
                      ? 'No opened emails yet.'
                      : status === 'sent'
                        ? 'Every tracked email has been opened 🎉'
                        : 'No tracked emails yet. Send one from Gmail with the MailPulse extension.'}
                </td></tr>
              )}
              {rows.map((t) => {
                const people = t.recipients?.length
                  ? t.recipients
                  : [{ id: t.id, recipient: t.recipient, recipientName: t.recipientName, recipientType: t.recipientType || 'TO' }]
                const r = recipientInfo(t.recipient, t.recipientName)
                const total = people.length > 1 ? people.length : r.others + 1
                const who = plusOthers(people[0] || r.first, total)
                const title = people.length > 1
                  ? people.map((p) => `${displayName(p) || p.recipient} (${p.recipientType || 'TO'})`).join(', ')
                  : t.recipient
                return (
                  <tr key={t.groupId || t.id} className="clickable" onClick={() => openDetail(t)}>
                    <td>
                      <div className="contact">
                        <Avatar name={who.name || t.subject} size={28} />
                        <span className="ellipsis" title={title}>
                          {who.name || '—'}
                          {who.others > 0 && <span className="muted"> +{who.others}</span>}
                        </span>
                        <PermissionIcon reason={t.groupFallback} />
                      </div>
                    </td>
                    <td className="ellipsis" title={t.subject}>{t.subject || '(no subject)'}</td>
                    <td><StatusBadge status={t.status} /></td>
                    <td title={fmtDateTime(t.sentAt)}>{timeAgo(t.sentAt)}</td>
                    {pro && (
                      <td title={t.firstOpenedAt ? fmtDateTime(t.firstOpenedAt) : ''}>
                        {t.firstOpenedAt ? timeAgo(t.firstOpenedAt) : <span className="muted">—</span>}
                      </td>
                    )}
                    {pro && <td className="num">{t.openCount || 0}</td>}
                    {pro && <td className="num">{t.clickCount ? <b className="clickn">{t.clickCount}</b> : 0}</td>}
                    <td className="act">
                      <RowMenu
                        onView={() => openDetail(t)}
                        onCopy={() => copy(people.map((p) => p.recipient).filter(Boolean).join(', ') || t.recipient)}
                        onOpenGmail={() => {
                          // Open the sender-view window before the new Gmail tab loads the pixel.
                          markSenderView(t.id).catch(() => {})
                          window.open(gmailOpenUrl(t), '_blank', 'noopener')
                        }}
                        onDelete={() => remove(t)}
                      />
                    </td>
                  </tr>
                )
              })}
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
    </>
  )
}
