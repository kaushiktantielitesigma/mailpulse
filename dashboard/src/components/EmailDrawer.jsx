import { useEffect, useState } from 'react'
import { deleteTracking, fetchEvents, fetchLinks } from '../services/api.js'
import StatusBadge from './StatusBadge.jsx'
import GroupRecipients from './GroupRecipients.jsx'
import { fmtDateTime, timeAgo } from '../utils.js'

export default function EmailDrawer({ email, onClose, onDeleted }) {
  const [events, setEvents] = useState(null) // { opens: [...], clicks: [...] }
  const [links, setLinks] = useState([])
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    setEvents(null)
    setLinks([])
    setError('')
    Promise.all([fetchEvents(email.id), fetchLinks(email.id)])
      .then(([ev, l]) => {
        setEvents({ opens: ev.events, clicks: ev.clicks || [] })
        setLinks(l.links)
      })
      .catch((e) => setError(e.message))
  }, [email.id, email.openCount, email.clickCount])

  // One timeline: sent, every open signal and every link click, oldest first.
  const timeline = events
    ? [
        ...events.opens.map((e) => ({ type: 'open', at: e.occurredAt })),
        ...events.clicks.map((e) => ({ type: 'click', at: e.occurredAt, url: e.url })),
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

  return (
    <>
      <div className="scrim" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label="Email details">
        <div className="drawer-head">
          <h3>{email.subject || '(no subject)'}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <dl className="facts">
          <dt>To</dt><dd>{email.recipientName ? `${email.recipientName} <${email.recipient}>` : email.recipient || '—'}{email.recipientType && email.recipientType !== 'TO' ? ` (${email.recipientType})` : ''}</dd>
          <dt>Status</dt><dd><StatusBadge status={email.status} /></dd>
          <dt>Sent</dt><dd>{fmtDateTime(email.sentAt)}</dd>
          <dt>First open detected</dt><dd>{fmtDateTime(email.firstOpenedAt)}</dd>
          <dt>Last open detected</dt><dd>{email.lastOpenedAt ? `${fmtDateTime(email.lastOpenedAt)} (${timeAgo(email.lastOpenedAt)})` : '—'}</dd>
          <dt>Open signals</dt><dd>{email.openCount}</dd>
          <dt>Link clicks</dt><dd>{email.clickCount || 0}{email.lastClickedAt ? ` (last ${timeAgo(email.lastClickedAt)})` : ''}</dd>
        </dl>

        {email.groupId && <GroupRecipients groupId={email.groupId} currentId={email.id} refreshKey={`${email.openCount}:${email.clickCount}`} />}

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
                  <div className="muted small">{fmtDateTime(e.at)}</div>
                  {e.type === 'click' && e.url && <div className="muted small ellipsis" title={e.url} style={{ maxWidth: 280 }}>{e.url}</div>}
                </div>
              </li>
            )
          })}
        </ol>
        {events && timeline.length === 0 && <div className="muted small">No open signal or link click received yet.</div>}

        <p className="note">
          Repeated signals can come from the same person re-opening the email, or from Gmail/Apple proxies and security scanners. Treat counts as approximate.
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
