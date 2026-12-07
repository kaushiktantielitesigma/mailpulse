import { useEffect, useState } from 'react'
import { clearAuth, getAuth } from './services/api.js'
import { sendAuthToExtension, sendLogoutToExtension } from './services/extensionBridge.js'
import { navigate, useLocation } from './router.js'
import Login from './pages/Login.jsx'
import Landing from './pages/Landing.jsx'
import Dashboard from './pages/Dashboard.jsx'
import GettingStarted from './pages/GettingStarted.jsx'
import Pricing from './pages/Pricing.jsx'
import PlansPage from './pages/PlansPage.jsx'

const PUBLIC = new Set(['/', '/login', '/getting-started', '/pricing', '/plans'])

export default function App() {
  const { pathname } = useLocation()
  const [auth, setAuth] = useState(getAuth())

  // Keep the extension signed in with whatever account is active in the dashboard.
  useEffect(() => {
    if (auth?.token) sendAuthToExtension(auth)
  }, [auth])

  // Public unknown paths → landing; signed-in /login → app home
  useEffect(() => {
    if (!auth && !PUBLIC.has(pathname)) navigate('/', { replace: true })
    if (auth && pathname === '/login') navigate('/latest-activity', { replace: true })
  }, [auth, pathname])

  const logout = () => {
    clearAuth()
    sendLogoutToExtension()
    setAuth(null)
    navigate('/', { replace: true })
  }

  if (pathname === '/getting-started') return <GettingStarted />
  // Onboarding choose-plan step (after Google sign-in)
  if (pathname === '/pricing') return <Pricing />
  // Dedicated Plans & pricing page (public + signed-in)
  if (pathname === '/plans') return <PlansPage />

  if (!auth) {
    if (pathname === '/login') return <Login onSuccess={() => setAuth(getAuth())} />
    return <Landing />
  }

  if (pathname === '/login') return null
  return <Dashboard email={auth.email} onLogout={logout} />
}
