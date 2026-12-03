import { useState } from 'react'
import { authenticate } from '../services/api.js'
import { navigate } from '../router.js'

export default function Login({ onSuccess }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await authenticate('login', email, password)
      onSuccess()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <h1><span className="logo">✓✓</span> MailPulse</h1>
        <p className="muted">Sign in to see who opened your emails.</p>
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input type="password" placeholder="Password (min 8 characters)" value={password} onChange={(e) => setPassword(e.target.value)} minLength={8} required />
        {error && <div className="error">{error}</div>}
        <button className="btn" disabled={busy}>{busy ? 'Please wait…' : 'Sign in'}</button>
        <button type="button" className="link" onClick={() => navigate('/getting-started')}>
          New to MailPulse? Get started
        </button>
      </form>
    </div>
  )
}
