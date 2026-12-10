import { useEffect, useRef, useState } from 'react'
import { finishGoogleSignIn } from '../services/api.js'
import { sendAuthToExtension } from '../services/extensionBridge.js'
import { navigate } from '../router.js'
import BrandHeader from '../components/BrandHeader.jsx'

const ERRORS = {
  denied: 'Google sign-in was cancelled.',
  failed: 'Google did not finish the sign-in. Please try again.',
}

/** Google sends the browser back here (#token=… or #error=…) after "Continue with Google". */
export default function GoogleCallback({ onSignedIn }) {
  const [error, setError] = useState('')
  const [from, setFrom] = useState('login')
  const handled = useRef(false)

  useEffect(() => {
    if (handled.current) return // StrictMode runs effects twice; the hash is read once
    handled.current = true
    const p = new URLSearchParams(window.location.hash.slice(1))
    window.history.replaceState({}, '', window.location.pathname) // the token must not stay in the address bar
    const origin = p.get('from') === 'signup' ? 'signup' : 'login'
    setFrom(origin)
    if (!p.get('token')) {
      setError(ERRORS[p.get('error')] || ERRORS.failed)
      return
    }
    finishGoogleSignIn({ token: p.get('token'), nonce: p.get('nonce') })
      .then((auth) => {
        sendAuthToExtension(auth)
        onSignedIn()
        if (!auth.onboarded) navigate('/pricing', { replace: true })
        else navigate('/latest-activity', { replace: true })
      })
      .catch((err) => setError(err.message))
  }, [onSignedIn])

  return (
    <div className="mk-page auth-page">
      <BrandHeader />
      <main className="auth-main">
        <div className="auth-card">
          {error ? (
            <>
              <div className="error">{error}</div>
              <button type="button" className="auth-link" onClick={() => navigate(from === 'signup' ? '/getting-started' : '/login', { replace: true })}>
                Try again
              </button>
            </>
          ) : (
            <p className="muted small auth-busy">Signing you in…</p>
          )}
        </div>
      </main>
    </div>
  )
}
