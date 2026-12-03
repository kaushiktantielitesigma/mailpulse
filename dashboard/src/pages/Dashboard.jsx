import { useState } from 'react'
import Emails from './Emails.jsx'
import Contacts from './Contacts.jsx'
import Avatar from '../components/Avatar.jsx'

const NAV = [
  { id: 'emails', label: 'Emails', icon: '✉' },
  { id: 'contacts', label: 'Contacts', icon: '👥' },
]

export default function Dashboard({ email, onLogout }) {
  const [view, setView] = useState('emails')

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="logo">✓✓</span> MailPulse</div>
        <nav>
          {NAV.map((n) => (
            <button key={n.id} className={view === n.id ? 'active' : ''} onClick={() => setView(n.id)}>
              <span className="nav-icon">{n.icon}</span> {n.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <div className="me"><Avatar name={email} size={28} /> <span className="ellipsis" title={email}>{email}</span></div>
          <button className="link" onClick={onLogout}>Sign out</button>
        </div>
      </aside>

      <main className="main">
        <header className="topbar">
          <h1>{view === 'emails' ? 'Emails' : 'Contacts'}</h1>
          <span className="muted small">
            “Open detected” is an approximate signal: images can be blocked, cached or preloaded by mail clients and scanners.
          </span>
        </header>
        {view === 'emails' ? <Emails onUnauthorized={onLogout} /> : <Contacts onUnauthorized={onLogout} />}
      </main>
    </div>
  )
}
