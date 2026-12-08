import { useCallback, useState } from 'react'
import { googleSignIn } from '../services/api.js'
import { sendAuthToExtension } from '../services/extensionBridge.js'
import { navigate } from '../router.js'
import BrandLogo from '../components/BrandLogo.jsx'
import BrandHeader from '../components/BrandHeader.jsx'
import GoogleButton, { GOOGLE_CLIENT_ID } from '../components/GoogleButton.jsx'

export default function Login({ onSuccess }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const onGoogle = useCallback(async (credential) => {
    setBusy(true)
    setError('')
    try {
      const auth = await googleSignIn(credential)
      sendAuthToExtension(auth)
      onSuccess()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }, [onSuccess])

  return (
    <div className="mk-page auth-page">
      <BrandHeader
        right={(
          <button type="button" className="auth-top-link" onClick={() => navigate('/getting-started')}>
            Create account
          </button>
        )}
      />
      <main className="auth-main">
        <div className="auth-card">
          <div className="auth-card-top">
            <BrandLogo variant="full" size="lg" className="auth-logo-full" />
            <h1>Welcome back</h1>
            <p>Sign in with Google to see who opened your emails.</p>
          </div>

          {GOOGLE_CLIENT_ID ? (
            <div className="auth-actions">
              <GoogleButton text="signin_with" onCredential={onGoogle} onError={setError} disabled={busy} />
              {busy && <p className="muted small auth-busy">Signing you in…</p>}
            </div>
          ) : (
            <div className="error">
              Google sign-in is not configured. Set VITE_GOOGLE_CLIENT_ID in the dashboard env and restart Vite.
            </div>
          )}

          {error && <div className="error">{error}</div>}

          <div className="auth-footer-links">
            <button type="button" className="auth-link" onClick={() => navigate('/getting-started')}>
              New to MailPulse? Get started
            </button>
            <button type="button" className="auth-link subtle" onClick={() => navigate('/')}>
              ← Back to home
            </button>
          </div>
        </div>
      </main>
    </div>
  )
}
