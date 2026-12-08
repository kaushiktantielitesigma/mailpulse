import { useEffect, useState } from 'react'
import { deleteTracking, fetchEvents, fetchLinks } from '../services/api.js'
import StatusBadge from './StatusBadge.jsx'
import { fmtDateTime, timeAgo } from '../utils.js'

function recipientOpenLabel(r) {
  if (r.openCount > 0) return 'Open detected'
  return 'No qualifying open detected'
}

export default function EmailDrawer({ email, onClose, onDeleted }) {
  const [events, setEvents] = useState(null) // { opens, clicks, recipients, pixelHits }
  const [links, setLinks] = useState([])
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [expanded, setExpanded] = useState({})

  useEffect(() => {
    setEvents(null)
    setLinks([])
    setError('')
    setExpanded({})
    Promise.all([fetchEvents(email.id), fetchLinks(email.id)])
      .then(([ev, l]) => {
        setEvents({
          opens: ev.events,
          clicks: ev.clicks || [],
          recipients: ev.recipients || [],
          pixelHits: ev.pixelHits || [],
        })
        setLinks(l.links)
      })
      .catch((e) => setError(e.message))
  }, [email.id, email.openCount, email.clickCount])

  const recipients = events?.recipients || []
  const showRecipients = recipients.length > 0

  // One timeline: sent, every open signal and every link click, oldest first.
  const timeline = events
    ? [
        ...events.opens.map((e) => ({
          type: 'open',
          at: e.occurredAt,
          recipientEmail: e.recipientEmail,
        })),
        ...events.clicks.map((e) => ({
          type: 'click',
          at: e.occurredAt,
          url: e.url,
          recipientEmail: e.recipientEmail,
        })),
      ].sort((a, b) => new Date(a.at) - new Date(b.at))
    : []

  // Esc closes the drawer
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose])

  const remove = async () => {
    try {
      await deleteTracking(email.id)
      onDeleted()
    } catch (e) {
      setError(e.message)
    }
  }

  const toggle = (id) => setExpanded((s) => ({ ...s, [id]: !s[id] }))

  const clicksForRecipient = (recipientId) =>
    (events?.clicks || []).filter((c) => c.recipientId === recipientId)

  const latestClassification = (recipientId) => {
    const hits = (events?.pixelHits || []).filter((h) => h.recipientId === recipientId)
    return hits[0]?.classification || null
  }

  const statusHint = (r) => {
    if (r.openCount > 0) return 'Open detected'
    const c = latestClassification(r.id)
    if (c === 'pending') return 'Pending'
    if (c === 'likely_automated') return 'Likely automated'
    if (c === 'uncertain') return 'Uncertain'
    if (c === 'sender_view') return 'Sender view (ignored)'
    if ((r.pixelHitCount || 0) > 0) return 'No qualifying open detected'
    return 'No activity'
  }

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Email details">
        <div className="drawer-head">
          <h3>{email.subject || '(no subject)'}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <dl className="facts">
          <dt>To</dt><dd>{email.recipient || '—'}</dd>
          <dt>Status</dt><dd><StatusBadge status={email.status} /></dd>
          <dt>Sent</dt><dd>{fmtDateTime(email.sentAt)}</dd>
          <dt>First open detected</dt><dd>{fmtDateTime(email.firstOpenedAt)}</dd>
          <dt>Last open detected</dt><dd>{email.lastOpenedAt ? `${fmtDateTime(email.lastOpenedAt)} (${timeAgo(email.lastOpenedAt)})` : '—'}</dd>
          <dt>Open signals</dt><dd>{email.openCount}</dd>
          <dt>Link clicks</dt><dd>{email.clickCount || 0}{email.lastClickedAt ? ` (last ${timeAgo(email.lastClickedAt)})` : ''}</dd>
        </dl>

        {showRecipients && (
          <>
            <h4>Recipients</h4>
            <ul className="recipientlist">
              {recipients.map((r) => {
                const open = expanded[r.id]
                const rClicks = clicksForRecipient(r.id)
                const linkSummary = new Map()
                for (const c of rClicks) {
                  const key = c.url || c.label || 'link'
                  linkSummary.set(key, (linkSummary.get(key) || 0) + 1)
                }
                return (
                  <li key={r.id} className="recipient-row">
                    <button type="button" className="recipient-toggle" onClick={() => toggle(r.id)}>
                      <span className="recipient-main">
                        <b>{r.email}</b>{' '}
                        <span className="muted small">({String(r.type || 'to').toUpperCase()})</span>
                      </span>
                      <span className="muted small">{statusHint(r)}</span>
                      <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                    </button>
                    {open && (
                      <div className="recipient-detail">
                        <div>{recipientOpenLabel(r)}</div>
                        {r.firstOpenedAt && (
                          <div className="muted small">First open: {fmtDateTime(r.firstOpenedAt)}</div>
                        )}
                        <div className="muted small">Open count: {r.openCount}</div>
                        <div className="muted small">Link clicks: {r.clickCount || 0}</div>
                        {linkSummary.size === 0 ? (
                          <div className="muted small">No link clicks detected</div>
                        ) : (
                          <ul className="small">
                            {[...linkSummary.entries()].map(([url, n]) => (
                              <li key={url}>
                                <span className="ellipsis" title={url}>{url}</span>: {n}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          </>
        )}

        {links.length > 0 && (
          <>
            <h4>Links in this email</h4>
            <ul className="linklist">
              {links.map((l) => (
                <li key={l.id}>
                  <div className="grow">
                    <a href={l.url} target="_blank" rel="noopener noreferrer" className="ellipsis" title={l.url}>{l.label || l.url}</a>
                    <div className="muted small ellipsis" title={l.url}>{l.url}</div>
                  </div>
                  <div className={`clickpill ${l.clickCount ? 'on' : ''}`} title={l.lastClickedAt ? `Last click ${fmtDateTime(l.lastClickedAt)}` : 'Not clicked yet'}>
                    {l.clickCount} click{l.clickCount === 1 ? '' : 's'}
                  </div>
                </li>
              ))}
            </ul>
          </>
        )}

        <h4>Timeline</h4>
        {error && <div className="error">{error}</div>}
        <ol className="timeline">
          <li><span className="tl-dot sent" /> <div><b>Sent</b><div className="muted small">{fmtDateTime(email.sentAt)}</div></div></li>
          {events === null && !error && <li className="muted small">Loading…</li>}
          {timeline.map((e, i) => {
            const firstOfKind = timeline.findIndex((x) => x.type === e.type) === i
            return (
              <li key={i}>
                <span className={`tl-dot ${e.type}`} />
                <div>
                  <b>{e.type === 'click' ? (firstOfKind ? 'Link clicked' : 'Link clicked again') : firstOfKind ? 'Open detected' : 'Open signal again'}</b>
                  {e.recipientEmail && <div className="muted small">{e.recipientEmail}</div>}
                  <div className="muted small">{fmtDateTime(e.at)}</div>
                  {e.type === 'click' && e.url && <div className="muted small ellipsis" title={e.url} style={{ maxWidth: 280 }}>{e.url}</div>}
                </div>
              </li>
            )
          })}
        </ol>
        {events && timeline.length === 0 && <div className="muted small">No open signal or link click received yet.</div>}

        <p className="note">
          Repeated signals can come from the same person re-opening the email, or from Gmail/Apple proxies and security scanners. Treat counts as approximate. A pixel or redirect is not proof of a human read.
        </p>

        <div className="drawer-foot">
          {confirming ? (
            <>
              <span className="muted small">Delete this record and its history?</span>
              <button className="btn danger" onClick={remove}>Delete</button>
              <button className="btn ghost" onClick={() => setConfirming(false)}>Cancel</button>
            </>
          ) : (
            <button className="btn ghost danger-text" onClick={() => setConfirming(true)}>Delete record</button>
          )}
        </div>
      </aside>
    </>
  )
}
