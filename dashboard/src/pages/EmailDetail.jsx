import { useEffect, useState } from 'react'
import { deleteTracking, fetchEvents, fetchGroup, fetchOne, getAuth } from '../services/api.js'
import { navigate } from '../router.js'
import StatusBadge from '../components/StatusBadge.jsx'
import GroupRecipients from '../components/GroupRecipients.jsx'
import GmailPermissionNote from '../components/GmailPermissionNote.jsx'
import { isProPlan } from '../plan.js'
import { displayName, fmtDateTime, gmailOpenUrl, sortRecipients, timeAgo } from '../utils.js'

function UpgradeCard({ title, body }) {
  return (
    <div className="upgrade-card">
      <h3>{title}</h3>
      <p>{body}</p>
      <a href="/plans" className="btn upgrade" onClick={(e) => { e.preventDefault(); navigate('/plans') }}>
        Upgrade to Pro
      </a>
      <div className="muted small">Who opened · open counts · link clicks</div>
    </div>
  )
}

export default function EmailDetail({ id, from, onUnauthorized }) {
  const [email, setEmail] = useState(null)
  const [events, setEvents] = useState(null)
  const [group, setGroup] = useState(null)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [loading, setLoading] = useState(true)
  const pro = isProPlan(getAuth()?.plan)

  const backTo = from && from.startsWith('/') ? from : '/email-tracking'

  useEffect(() => {
    let gone = false
    setLoading(true)
    setError('')
    setEvents(null)
    setGroup(null)
    fetchOne(id)
      .then(async (e) => {
        if (gone) return
        let next = e
        let g = null
        if (e.groupId) {
          g = await fetchGroup(e.groupId).catch(() => null)
          if (g?.recipients?.length) {
            next = {
              ...e,
              recipients: sortRecipients(g.recipients.map((r) => ({
                id: r.id,
                recipient: r.recipient,
                recipientName: r.recipientName || '',
                recipientType: r.recipientType || 'TO',
              }))),
              openCount: g.recipients.reduce((n, r) => n + (r.openCount || 0), 0),
              clickCount: g.recipients.reduce((n, r) => n + (r.clickCount || 0), 0),
              status: g.recipients.some((r) => r.status === 'opened' || (r.openCount || 0) > 0) ? 'opened' : e.status,
              firstOpenedAt: g.recipients.map((r) => r.firstOpenedAt).filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[0] || e.firstOpenedAt,
            }
          }
        }
        setEmail(next)
        setGroup(g)
        const ev = await fetchEvents(e.id)
        if (gone) return
        setEvents({ opens: ev.events, clicks: ev.clicks || [] })
      })
      .catch((err) => {
        if (gone) return
        if (err.status === 401) return onUnauthorized()
        setError(err.status === 404 ? 'That email no longer exists.' : err.message)
      })
      .finally(() => !gone && setLoading(false))
    return () => { gone = true }
  }, [id, onUnauthorized])

  const openTimeline = events
    ? events.opens.map((e) => ({ type: 'open', at: e.occurredAt })).sort((a, b) => new Date(a.at) - new Date(b.at))
    : []

  const remove = async () => {
    try {
      await deleteTracking(email.id)
      navigate(backTo, { replace: true })
    } catch (e) {
      setError(e.message)
    }
  }

  const people = email?.recipients?.length
    ? sortRecipients(email.recipients)
    : email
      ? [{ id: email.id, recipient: email.recipient, recipientName: email.recipientName, recipientType: email.recipientType || 'TO' }]
      : []

  const opened = email?.status === 'opened' || (email?.openCount || 0) > 0
  const hasClicks = (email?.clickCount || 0) > 0 || (group?.clicked || 0) > 0
  const openSignals = email?.openCount || 0
  const clickCount = email?.clickCount || 0

  return (
    <div className="email-detail-wrap">
      <div className="card email-detail">
        <div className="detail-bar">
          <button type="button" className="btn ghost" onClick={() => navigate(backTo)}>← Back</button>
        </div>

        {loading && <div className="empty small">Loading…</div>}
        {error && !email && <div className="error">{error}</div>}

        {email && (
          <>
            <header className="detail-hero">
              <div className="detail-hero-top">
                <div className="detail-title-block">
                  <h2>{email.subject || '(no subject)'}</h2>
                  <div className="muted small detail-sent">{fmtDateTime(email.sentAt)}</div>
                </div>
                <a
                  className="btn ghost"
                  href={gmailOpenUrl(email)}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Open in Gmail
                </a>
              </div>

              <div className="recip-pills" aria-label="Recipients">
                {people.map((p) => (
                  <span key={p.id || p.recipient} className="recip-pill" title={p.recipient}>
                    {displayName(p) || p.recipient || '—'}
                    {(people.length > 1 || email.groupId) && (
                      <em className={`rtype rtype-${(p.recipientType || 'TO').toLowerCase()}`}>{p.recipientType || 'TO'}</em>
                    )}
                  </span>
                ))}
              </div>

              <div className="detail-stats">
                <div className={`dstat ${opened ? 'on' : ''}`}>
                  <span className="dstat-ico" aria-hidden="true">👁</span>
                  <div>
                    {pro ? (
                      <>
                        <b>{openSignals} open{openSignals === 1 ? '' : 's'}</b>
                        <div className="muted small">{opened && email.firstOpenedAt ? `First ${timeAgo(email.firstOpenedAt)}` : 'No opens yet'}</div>
                      </>
                    ) : (
                      <>
                        <b>{opened ? 'Opened' : 'Not opened'}</b>
                        <div className="muted small">{opened ? 'Open detected' : 'Waiting for a signal'}</div>
                      </>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  className={`dstat dstat-btn ${pro && hasClicks ? 'on' : ''}`}
                  onClick={() => navigate(pro ? '/link-tracking' : '/plans')}
                >
                  <span className="dstat-ico" aria-hidden="true">🔗</span>
                  <div>
                    {pro ? (
                      <>
                        <b>{clickCount} click{clickCount === 1 ? '' : 's'}</b>
                        <div className="muted small">Open Link tracking</div>
                      </>
                    ) : (
                      <>
                        <b>Link tracking</b>
                        <div className="muted small">Pro feature</div>
                      </>
                    )}
                  </div>
                </button>

                <div className="dstat-side">
                  {pro ? <StatusBadge status={email.status} /> : (
                    <button type="button" className="btn upgrade" onClick={() => navigate('/plans')}>
                      Upgrade to Pro
                    </button>
                  )}
                </div>
              </div>
            </header>

            <section className="detail-panel">
              <GmailPermissionNote reason={email.groupFallback} />
              {email.groupId && (
                <GroupRecipients
                  groupId={email.groupId}
                  currentId={email.id}
                  refreshKey={`${email.openCount}:${email.clickCount}`}
                  pro={pro}
                  mode="opens"
                />
              )}

              {!pro && (
                <div className="paywall-block">
                  <h4>Email activity</h4>
                  <div className="paywall-stage">
                    <ol className="timeline paywall-blur" aria-hidden="true">
                      <li><span className="tl-dot sent" /><div><b>Sent</b><div className="muted small">{fmtDateTime(email.sentAt)}</div></div></li>
                      {opened && (
                        <>
                          <li><span className="tl-dot open" /><div><b>Open detected</b><div className="muted small">•••</div></div></li>
                          <li><span className="tl-dot open" /><div><b>Open signal again</b><div className="muted small">•••</div></div></li>
                        </>
                      )}
                    </ol>
                    <UpgradeCard
                      title={opened ? 'How many times, and when?' : 'Who opened, and when?'}
                      body={
                        opened
                          ? 'This email was opened. Upgrade to see the full count, who opened it, and every timestamp.'
                          : 'Upgrade to see who opens this email and how many times.'
                      }
                    />
                  </div>
                </div>
              )}

              {pro && (
                <>
                  <h4>Timeline</h4>
                  {error && <div className="error">{error}</div>}
                  <ol className="timeline">
                    <li>
                      <span className="tl-dot sent" />
                      <div><b>Sent</b><div className="muted small">{fmtDateTime(email.sentAt)}</div></div>
                    </li>
                    {events === null && !error && <li className="muted small">Loading…</li>}
                    {openTimeline.map((e, i) => (
                      <li key={i}>
                        <span className="tl-dot open" />
                        <div>
                          <b>{i === 0 ? 'Open detected' : 'Open signal again'}</b>
                          <div className="muted small">{fmtDateTime(e.at)}</div>
                        </div>
                      </li>
                    ))}
                  </ol>
                  {events && openTimeline.length === 0 && <div className="muted small">No open signal received yet.</div>}
                  <p className="note">
                    Repeated signals can come from re-opens or mail scanners. Treat counts as approximate.
                  </p>
                </>
              )}
            </section>

            <div className="detail-foot">
              {confirming ? (
                <>
                  <span className="muted small">Delete this record and its history?</span>
                  <button type="button" className="btn danger" onClick={remove}>Delete</button>
                  <button type="button" className="btn ghost" onClick={() => setConfirming(false)}>Cancel</button>
                </>
              ) : (
                <button type="button" className="btn ghost danger-text" onClick={() => setConfirming(true)}>Delete record</button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  )
}
