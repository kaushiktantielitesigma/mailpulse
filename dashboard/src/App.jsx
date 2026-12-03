import { useEffect, useState } from 'react'
import { clearAuth, getAuth } from './services/api.js'
import { sendAuthToExtension, sendLogoutToExtension } from './services/extensionBridge.js'
import { navigate, useLocation } from './router.js'
import Login from './pages/Login.jsx'
import Dashboard from './pages/Dashboard.jsx'
import GettingStarted from './pages/GettingStarted.jsx'
import Pricing from './pages/Pricing.jsx'

export default function App() {
  const { pathname } = useLocation()
  const [auth, setAuth] = useState(getAuth())

  // Keep the extension signed in with whatever account is active in the dashboard.
  useEffect(() => {
    if (auth?.token) sendAuthToExtension(auth)
  }, [auth])

  const logout = () => {
    clearAuth()
    sendLogoutToExtension()
    setAuth(null)
    navigate('/', { replace: true })
  }

  if (pathname === '/getting-started') return <GettingStarted />
  if (pathname === '/pricing') return <Pricing />

  return auth ? (
    <Dashboard email={auth.email} onLogout={logout} />
  ) : (
    <Login onSuccess={() => setAuth(getAuth())} />
  )
}
