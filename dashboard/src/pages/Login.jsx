import { useCallback, useState } from 'react'
import { googleSignIn } from '../services/api.js'
import { sendAuthToExtension } from '../services/extensionBridge.js'
import { navigate } from '../router.js'
import BrandLogo from '../components/BrandLogo.jsx'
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
    <div className="center">
      <div className="card login">
        <h1 className="login-brand"><BrandLogo variant="icon" size="lg" /> MailPulse</h1>
        <p className="muted">Sign in with Google to see who opened your emails.</p>
        {GOOGLE_CLIENT_ID ? (
          <>
            <GoogleButton text="signin_with" onCredential={onGoogle} onError={setError} disabled={busy} />
            {busy && <p className="muted small">Signing you in…</p>}
          </>
        ) : (
          <div className="error">
            Google sign-in is not configured. Set VITE_GOOGLE_CLIENT_ID in the dashboard env and restart Vite.
          </div>
        )}
        {error && <div className="error">{error}</div>}
        <button type="button" className="link" onClick={() => navigate('/getting-started')}>
          New to MailPulse? Get started
        </button>
        <button type="button" className="link" onClick={() => navigate('/')}>
          Back to home
        </button>
      </div>
    </div>
  )
}
