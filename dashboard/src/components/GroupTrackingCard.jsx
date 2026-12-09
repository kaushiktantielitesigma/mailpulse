import { useEffect, useState } from 'react'
import { connectGmail, disconnectGmail, fetchGmailStatus } from '../services/api.js'

const REASONS = {
  denied: 'Google permission was not given.',
  scope: 'Please allow "Send email on your behalf" on the Google screen.',
  expired: 'The connect link expired. Try again.',
  account: 'Your MailPulse session changed. Sign in and try again.',
  failed: 'Google did not finish the connection. Try again.',
}

/** Settings > Gmail: connect the Gmail account used to send group emails as one copy per recipient. */
export default function GroupTrackingCard() {
  const [status, setStatus] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get('gmail') === 'connected') return { tone: 'ok', text: 'Gmail connected. Group emails will now be tracked per recipient.' }
    if (q.get('gmail') === 'error') return { tone: 'error', text: REASONS[q.get('reason')] || REASONS.failed }
    return null
  })

  useEffect(() => {
    if (new URLSearchParams(window.location.search).has('gmail')) window.history.replaceState({}, '', window.location.pathname)
    fetchGmailStatus().then(setStatus).catch((e) => setMsg({ tone: 'error', text: e.message }))
  }, [])

  const connect = async () => {
    setBusy(true)
    try {
      const { url } = await connectGmail()
      window.location.assign(url)
    } catch (e) {
      setMsg({ tone: 'error', text: e.message })
      setBusy(false)
    }
  }
  const disconnect = async () => {
    setBusy(true)
    try {
      await disconnectGmail()
      setStatus(await fetchGmailStatus())
      setMsg({ tone: 'ok', text: 'Disconnected. Group emails are tracked as a whole again.' })
    } catch (e) {
      setMsg({ tone: 'error', text: e.message })
    }
    setBusy(false)
  }

  return (
    <div className="card group-card">
      <h3>See who opened a group email</h3>
      {status?.serverMode === 'split' ? (
        <p className="muted small">
          When an email has several recipients (To, CC or BCC), MailPulse sends each person their own copy with their own
          tracking image, so you see “Yash opened”, then “Priya opened”. Each copy shows only that recipient’s address, so
          reply-all reaches only you, and your Sent folder shows one email per recipient.
        </p>
      ) : (
        <p className="muted small">
          When an email has several recipients (To, CC or BCC), every person sees a normal email with the full To and CC
          list, and your Sent folder keeps one email, as usual. Behind the scenes each person gets their own tracking
          image, so you see “Yash opened”, then “Priya opened”.
        </p>
      )}
      <p className="muted small">
        Not used for replies, forwards, emails with attachments or pasted images, or more than 20 recipients: those are
        tracked as a whole.
      </p>
      {msg && <div className={msg.tone === 'error' ? 'error' : 'note'}>{msg.text}</div>}
      {!status ? (
        <p className="muted small">Checking…</p>
      ) : !status.configured ? (
        <p className="note">Per-recipient tracking is not set up on this MailPulse server yet (Google OAuth client secret missing).</p>
      ) : status.connected ? (
        <>
          {status.needsReconnect && (
            <div className="note">
              This connection only allows separate copies per recipient. Reconnect and allow full Gmail access so group
              emails look like a normal send.
            </div>
          )}
          <div className="group-card-row">
            <span>Connected: <b>{status.email}</b></span>
            <span>
              {status.needsReconnect && <button className="btn" disabled={busy} onClick={connect}>Reconnect Gmail</button>}{' '}
              <button className="btn ghost danger-text" disabled={busy} onClick={disconnect}>Disconnect</button>
            </span>
          </div>
        </>
      ) : (
        <div className="group-card-row">
          <span className="muted small">
            {status.serverMode === 'split'
              ? 'Google will ask for permission to send email as you. MailPulse cannot read your mailbox.'
              : 'Google will ask for full Gmail access. MailPulse only uses it to send your group emails and keep one copy in Sent; it does not read your emails.'}
          </span>
          <button className="btn" disabled={busy} onClick={connect}>Connect Gmail</button>
        </div>
      )}
    </div>
  )
}
