import { useEffect, useState } from 'react'
import { deleteTracking, fetchEvents } from '../services/api.js'
import StatusBadge from './StatusBadge.jsx'
import { fmtDateTime, timeAgo } from '../utils.js'

export default function EmailDrawer({ email, onClose, onDeleted }) {
  const [events, setEvents] = useState(null)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)

  useEffect(() => {
    setEvents(null)
    setError('')
    fetchEvents(email.id)
      .then((r) => setEvents(r.events))
      .catch((e) => setError(e.message))
  }, [email.id])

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
          <dt>To</dt><dd>{email.recipient || '—'}</dd>
          <dt>Status</dt><dd><StatusBadge status={email.status} /></dd>
          <dt>Sent</dt><dd>{fmtDateTime(email.sentAt)}</dd>
          <dt>First open detected</dt><dd>{fmtDateTime(email.firstOpenedAt)}</dd>
          <dt>Last open detected</dt><dd>{email.lastOpenedAt ? `${fmtDateTime(email.lastOpenedAt)} (${timeAgo(email.lastOpenedAt)})` : '—'}</dd>
          <dt>Open signals</dt><dd>{email.openCount}</dd>
        </dl>

        <h4>Timeline</h4>
        {error && <div className="error">{error}</div>}
        <ol className="timeline">
          <li><span className="tl-dot sent" /> <div><b>Sent</b><div className="muted small">{fmtDateTime(email.sentAt)}</div></div></li>
          {events === null && !error && <li className="muted small">Loading…</li>}
          {events?.slice().reverse().map((e, i) => (
            <li key={i}>
              <span className="tl-dot open" />
              <div><b>{i === 0 ? 'Open detected' : 'Open signal again'}</b><div className="muted small">{fmtDateTime(e.occurredAt)}</div></div>
            </li>
          ))}
        </ol>
        {events && events.length === 0 && <div className="muted small">No open signal received yet.</div>}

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
