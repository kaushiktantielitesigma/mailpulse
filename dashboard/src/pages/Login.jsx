import { useState } from 'react'
import { navigate } from '../router.js'
import BrandLogo from '../components/BrandLogo.jsx'
import BrandHeader from '../components/BrandHeader.jsx'
import GoogleButton from '../components/GoogleButton.jsx'

export default function Login() {
  const [error, setError] = useState('')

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

          <div className="auth-actions">
            <GoogleButton from="login" label="Sign in with Google" onError={setError} />
          </div>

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
