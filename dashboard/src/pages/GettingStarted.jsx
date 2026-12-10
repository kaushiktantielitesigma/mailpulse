import { useEffect, useState } from 'react'
import { getAuth } from '../services/api.js'
import { detectExtension } from '../services/extensionBridge.js'
import { navigate } from '../router.js'
import GoogleButton from '../components/GoogleButton.jsx'
import BrandHeader, { StepDots } from '../components/BrandHeader.jsx'
import BrandLogo from '../components/BrandLogo.jsx'

const Key = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="8" cy="15" r="4" /><path d="M10.8 12.2L20 3M16 7l3 3" />
  </svg>
)
const Lock = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 018 0v3" />
  </svg>
)
const Shield = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3l8 3v6c0 4.5-3.2 8.2-8 9-4.8-.8-8-4.5-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" />
  </svg>
)
const Envelope = () => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ea4335" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" />
  </svg>
)

export default function GettingStarted() {
  const [error, setError] = useState('')
  const [extensionFound, setExtensionFound] = useState(null)

  useEffect(() => {
    const auth = getAuth()
    if (!auth?.token) return
    if (auth.onboarded) navigate('/latest-activity', { replace: true })
    else navigate('/pricing', { replace: true })
  }, [])

  useEffect(() => {
    const stop = detectExtension(() => setExtensionFound(true))
    const t = setTimeout(() => setExtensionFound((v) => (v === null ? false : v)), 1500)
    return () => { stop(); clearTimeout(t) }
  }, [])

  return (
    <div className="mk-page auth-page">
      <BrandHeader
        home={false}
        right={(
          <button type="button" className="auth-top-link" onClick={() => navigate('/login')}>
            Log in
          </button>
        )}
      />
      <main className="mk-center auth-signup">
        <div className="connect-icons">
          <span className="connect-chip"><BrandLogo variant="icon" size="lg" /></span>
          <span className="dots" aria-hidden="true">···</span>
          <span className="gmail-chip"><Envelope /></span>
        </div>
        <h1 className="mk-title">Connect Gmail</h1>
        <StepDots step={1} />

        {extensionFound === false && (
          <div className="msg warn" style={{ maxWidth: 440 }}>
            The MailPulse extension was not detected on this page. You can still create your account now; install or reload the extension, then it will sign in automatically.
          </div>
        )}

        <div className="trust-card">
          <div className="trust-row">
            <Key />
            <div>
              <b>Permissions we need</b>
              <p>
                Your email address, and permission to send email as you. Sending is used only for emails with several
                recipients, so you can see <b>which</b> person opened. MailPulse never reads your inbox. You can untick
                it on the Google screen: everything else still works.
              </p>
            </div>
          </div>
          <div className="trust-row">
            <Lock />
            <div>
              <b>No data harvesting</b>
              <p>We store only the recipient, subject, status and timestamps of emails you choose to track. Never message bodies, and no IP address.</p>
            </div>
          </div>
          <div className="trust-row">
            <Shield />
            <div>
              <b>You&apos;re in control</b>
              <p>Turn tracking off per email, and delete any record from the dashboard whenever you want.</p>
            </div>
          </div>
        </div>

        <div className="connect-form">
          <p className="muted small auth-prompt">
            Sign up or sign in with the Google account you use for Gmail.
          </p>
          <GoogleButton from="signup" onError={setError} />
          {error && <div className="error">{error}</div>}
        </div>

        <p className="fine">
          Email tracking may need to be disclosed to recipients under your local privacy and anti-spam laws.
        </p>
        <button type="button" className="auth-link subtle" onClick={() => navigate('/')}>
          ← Back to home
        </button>
      </main>
    </div>
  )
}
