import { useEffect, useState } from 'react'
import { grantGmailPermission } from '../services/api.js'

export const PERMISSION_HINT = {
  no_permission:
    'Gmail permission was not given, so this group email was tracked as a whole: you can see that it was opened, but not by whom.',
  account_mismatch:
    'Sent from a different Gmail account than the one that gave permission, so this group email was tracked as a whole.',
}

/** Small ⚠ next to an email that was tracked as a whole because of missing Gmail permission. */
export function PermissionIcon({ reason }) {
  if (!PERMISSION_HINT[reason]) return null
  return (
    <span className="perm-warn" title={PERMISSION_HINT[reason]} aria-label={PERMISSION_HINT[reason]} role="img">
      !
    </span>
  )
}

const RESULT = {
  connected: { tone: 'ok', text: 'Permission given. Your next group emails will show which recipient opened.' },
  denied: { tone: 'bad', text: 'Google permission was not given.' },
  scope: { tone: 'bad', text: 'Please tick "Send email on your behalf" on the Google screen.' },
  expired: { tone: 'bad', text: 'The permission link expired. Try again.' },
  account: { tone: 'bad', text: 'Your MailPulse session changed. Sign in and try again.' },
  failed: { tone: 'bad', text: 'Google did not finish. Try again.' },
}

/** ?gmail=connected|error&reason=… left by the "Give permission" round trip. */
function readResult() {
  const q = new URLSearchParams(window.location.search)
  const value = q.get('gmail')
  if (!value) return null
  return value === 'connected' ? RESULT.connected : RESULT[q.get('reason')] || RESULT.failed
}

/** Email detail: explains the warning and offers "Give permission" (one Google screen, then back to this page). */
export default function GmailPermissionNote({ reason }) {
  const [result] = useState(readResult)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (!q.has('gmail')) return
    q.delete('gmail')
    q.delete('reason')
    const rest = q.toString()
    window.history.replaceState({}, '', `${window.location.pathname}${rest ? `?${rest}` : ''}`)
  }, [])

  if (result) return <div className={`perm-banner ${result.tone}`}>{result.text}</div>
  if (!PERMISSION_HINT[reason]) return null

  const give = async () => {
    setBusy(true)
    setError('')
    try {
      await grantGmailPermission(`${window.location.pathname}${window.location.search}`)
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div className="perm-banner" role="note">
      <PermissionIcon reason={reason} />
      <div>
        <b>Tracked as one email</b>
        {PERMISSION_HINT[reason]} Allow MailPulse to send email as you, and the next group emails will show who opened.
        {error && <div className="error" style={{ margin: '8px 0 0' }}>{error}</div>}
      </div>
      <button type="button" className="btn" disabled={busy} onClick={give}>
        {busy ? 'Opening Google…' : 'Give permission'}
      </button>
    </div>
  )
}
