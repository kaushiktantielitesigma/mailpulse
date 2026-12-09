import { useEffect, useState } from 'react'
import { fetchGroup } from '../services/api.js'
import { navigate } from '../router.js'
import Avatar from './Avatar.jsx'
import { fmtDateTime, timeAgo } from '../utils.js'

const linkText = (l) => l.label || l.url.replace(/^https?:\/\//, '').replace(/\/$/, '')

/**
 * Group email recipients.
 * mode: "opens" (default) | "links" — Activity tab vs Link tracking tab.
 */
export default function GroupRecipients({ groupId, currentId, refreshKey, pro = false, mode = 'opens' }) {
  const [data, setData] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let gone = false
    setError('')
    fetchGroup(groupId)
      .then((d) => !gone && setData(d))
      .catch((e) => !gone && setError(e.message))
    return () => { gone = true }
  }, [groupId, refreshKey])

  if (error) return <div className="error">{error}</div>
  if (!data) return <div className="muted small">Loading recipients…</div>

  const nameById = new Map(data.recipients.map((r) => [r.id, r.recipientName || r.recipient]))
  const links = data.links ?? []
  const clicks = data.clicks ?? []

  if (mode === 'links') {
    if (!pro) return null
    const activity = clicks.map((c) => ({ ...c, kind: 'click' })).sort((a, b) => new Date(a.occurredAt) - new Date(b.occurredAt))
    return (
      <div className="group-recipients">
        {links.length > 0 && (
          <>
            <h4>Clicks by recipient</h4>
            <ul className="group-links">
              {links.map((l) => (
                <li key={l.url}>
                  <div className="group-link-head">
                    <a href={l.url} target="_blank" rel="noreferrer noopener" className="ellipsis" title={l.url}>{linkText(l)}</a>
                    <span className="muted small">{l.totalClicks} {l.totalClicks === 1 ? 'click' : 'clicks'}</span>
                  </div>
                  {l.recipients.length > 0 ? (
                    <table className="group-table group-link-table">
                      <tbody>
                        {l.recipients.map((c) => (
                          <tr key={c.trackingId} className={c.trackingId === currentId ? 'current' : ''}>
                            <td className="ellipsis">{nameById.get(c.trackingId) || 'A recipient'}</td>
                            <td title={fmtDateTime(c.firstClickedAt)}>First {fmtDateTime(c.firstClickedAt)}</td>
                            <td title={fmtDateTime(c.lastClickedAt)}>Last {timeAgo(c.lastClickedAt)}</td>
                            <td className="num">{c.clickCount}×</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <div className="muted small">Nobody clicked this link yet</div>
                  )}
                </li>
              ))}
            </ul>
          </>
        )}
        {activity.length > 0 && (
          <>
            <h4>Click order</h4>
            <ol className="timeline">
              {activity.map((e, i) => (
                <li key={i}>
                  <span className="tl-dot click" />
                  <div>
                    <b>{nameById.get(e.trackingId) || 'A recipient'}</b>{' '}
                    clicked <a href={e.url} target="_blank" rel="noreferrer noopener" title={e.url}>{linkText(e)}</a>
                    <div className="muted small">{fmtDateTime(e.occurredAt)}</div>
                  </div>
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
    )
  }

  // opens mode
  const activity = data.opens.map((o) => ({ ...o, kind: 'open' })).sort((a, b) => new Date(a.occurredAt) - new Date(b.occurredAt))

  return (
    <div className="group-recipients">
      <h4>
        Recipients
        {pro ? (
          <> · {data.opened} of {data.recipients.length} opened</>
        ) : (
          <> · {data.opened > 0 ? 'Opened' : 'Not opened yet'}</>
        )}
      </h4>
      <table className="group-table">
        <thead>
          <tr>
            <th>Recipient</th>
            <th>Type</th>
            <th>Status</th>
            {pro && <th>First open</th>}
            {pro && <th>Last open</th>}
            {pro && <th className="num">Opens</th>}
          </tr>
        </thead>
        <tbody>
          {data.recipients.map((r) => {
            const opened = (r.openCount || 0) > 0
            return (
              <tr key={r.id} className={r.id === currentId ? 'current' : ''}>
                <td>
                  <div className="contact">
                    <Avatar name={r.recipientName || r.recipient} size={24} />
                    <span className="ellipsis" title={r.recipient}>
                      {r.recipientName || r.recipient}
                      {r.recipientName && <div className="muted small ellipsis">{r.recipient}</div>}
                    </span>
                  </div>
                </td>
                <td><span className={`rtype rtype-${(r.recipientType || 'TO').toLowerCase()}`}>{r.recipientType || 'TO'}</span></td>
                <td>
                  {opened ? (
                    <span className="badge opened">Opened</span>
                  ) : (
                    <span className="muted small">Not opened</span>
                  )}
                </td>
                {pro && <td title={fmtDateTime(r.firstOpenedAt)}>{r.firstOpenedAt ? fmtDateTime(r.firstOpenedAt) : <span className="muted">—</span>}</td>}
                {pro && <td title={fmtDateTime(r.lastOpenedAt)}>{r.lastOpenedAt ? timeAgo(r.lastOpenedAt) : <span className="muted">—</span>}</td>}
                {pro && <td className="num">{r.openCount || 0}</td>}
              </tr>
            )
          })}
        </tbody>
      </table>

      {!pro && (
        <div className="link-gate compact">
          <div>
            <b>See who opened</b>
            <div className="muted small">Pro shows which recipient opened and how many times.</div>
          </div>
          <button type="button" className="btn ghost" onClick={() => navigate('/plans')}>Upgrade</button>
        </div>
      )}

      {pro && activity.length > 0 && (
        <>
          <h4>Open order</h4>
          <ol className="timeline">
            {activity.map((e, i) => (
              <li key={i}>
                <span className="tl-dot open" />
                <div>
                  <b>{nameById.get(e.trackingId) || 'A recipient'}</b> opened
                  <div className="muted small">{fmtDateTime(e.occurredAt)}</div>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  )
}
