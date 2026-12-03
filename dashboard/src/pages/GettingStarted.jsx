import { useCallback, useEffect, useState } from 'react'
import { authenticate, getAuth, googleSignIn } from '../services/api.js'
import { detectExtension, sendAuthToExtension } from '../services/extensionBridge.js'
import { navigate } from '../router.js'
import GoogleButton, { GOOGLE_CLIENT_ID } from '../components/GoogleButton.jsx'
import BrandHeader, { StepDots } from '../components/BrandHeader.jsx'

const Key = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="8" cy="15" r="4" /><path d="M10.8 12.2L20 3M16 7l3 3" /></svg>
const Lock = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="10" width="16" height="11" rx="2" /><path d="M8 10V7a4 4 0 018 0v3" /></svg>
const Shield = () => <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3l8 3v6c0 4.5-3.2 8.2-8 9-4.8-.8-8-4.5-8-9V6l8-3z" /><path d="M9 12l2 2 4-4" /></svg>
const Envelope = () => <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ea4335" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 7l9 6 9-6" /></svg>

export default function GettingStarted() {
  const [mode, setMode] = useState('register')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [extensionFound, setExtensionFound] = useState(null) // null = checking

  // Already signed in? Skip straight to the next step.
  useEffect(() => {
    const auth = getAuth()
    if (auth?.token) navigate(auth.onboarded ? '/' : '/pricing', { replace: true })
  }, [])

  useEffect(() => {
    const stop = detectExtension(() => setExtensionFound(true))
    const t = setTimeout(() => setExtensionFound((v) => (v === null ? false : v)), 1500)
    return () => { stop(); clearTimeout(t) }
  }, [])

  const done = useCallback((auth) => {
    sendAuthToExtension(auth) // the extension is signed in with the same account
    navigate(auth.onboarded ? '/' : '/pricing')
  }, [])

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      done(await authenticate(mode, email, password))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  const onGoogle = useCallback(async (credential) => {
    setBusy(true)
    setError('')
    try {
      done(await googleSignIn(credential))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }, [done])

  return (
    <div className="mk-page">
      <BrandHeader />
      <main className="mk-center">
        <div className="connect-icons">
          <span className="logo big">✓✓</span><span className="dots">···</span><span className="gmail-chip"><Envelope /></span>
        </div>
        <h1 className="mk-title">Connect Gmail</h1>
        <StepDots step={1} />

        {extensionFound === false && (
          <div className="msg warn" style={{ maxWidth: 440 }}>
            The MailPulse extension was not detected on this page. You can still create your account now; install or reload the extension, then it will sign in automatically.
          </div>
        )}

        <div className="trust-card">
          <div className="trust-row"><Key /><div><b>Permissions we need</b><p>MailPulse only needs your email address to create your account. It does <b>not</b> ask for access to read your mailbox.</p></div></div>
          <div className="trust-row"><Lock /><div><b>No data harvesting</b><p>We store only the recipient, subject, status and timestamps of emails you choose to track. Never message bodies, and no IP address.</p></div></div>
          <div className="trust-row"><Shield /><div><b>You're in control</b><p>Turn tracking off per email, and delete any record from the dashboard whenever you want.</p></div></div>
        </div>

        <form className="connect-form" onSubmit={submit}>
          <GoogleButton onCredential={onGoogle} onError={setError} />
          {GOOGLE_CLIENT_ID && <div className="or"><span>or</span></div>}
          <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          <input type="password" placeholder="Password (min 8 characters)" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
          {error && <div className="error">{error}</div>}
          <button className="btn black" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'register' ? 'Continue' : 'Sign in & continue'}
          </button>
          <button type="button" className="link" onClick={() => { setMode(mode === 'register' ? 'login' : 'register'); setError('') }}>
            {mode === 'register' ? 'Already have an account? Sign in' : 'New to MailPulse? Create an account'}
          </button>
        </form>

        <p className="fine">Email tracking may need to be disclosed to recipients under your local privacy and anti-spam laws.</p>
      </main>
    </div>
  )
}
