const API = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '')
const KEY = 'mailpulse_auth'

export const getAuth = () => {
  try {
    return JSON.parse(localStorage.getItem(KEY))
  } catch {
    return null
  }
}
export const setAuth = (a) => localStorage.setItem(KEY, JSON.stringify(a))
export const clearAuth = () => localStorage.removeItem(KEY)

async function request(path, { method = 'GET', body, token } = {}) {
  const auth = token ? { token } : getAuth()
  let res
  try {
    res = await fetch(`${API}${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw Object.assign(new Error('Cannot reach the MailPulse server'), { network: true })
  }
  if (res.status === 204) return null
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw Object.assign(new Error(data.details?.[0]?.message || data.error || 'Request failed'), {
      status: res.status,
    })
  }
  return data
}

const qs = (params) => {
  const clean = Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''))
  return new URLSearchParams(clean).toString()
}

const saveSession = (data) => {
  const auth = { token: data.token, email: data.user.email, plan: data.user.plan, onboarded: data.user.onboarded }
  setAuth(auth)
  return auth
}

/** Returns the saved auth object {token,email,plan,onboarded}. */
export async function authenticate(mode, email, password) {
  return saveSession(await request(`/api/auth/${mode}`, { method: 'POST', body: { email, password } }))
}

const GOOGLE_NONCE_KEY = 'mailpulse_google_nonce'

/** "Continue with Google": sends this tab to Google (identity + Gmail sending permission on one screen). */
export async function startGoogleSignIn(from) {
  const nonce = Array.from(crypto.getRandomValues(new Uint8Array(18)), (b) => b.toString(16).padStart(2, '0')).join('')
  sessionStorage.setItem(GOOGLE_NONCE_KEY, nonce)
  const { url } = await request('/api/auth/google/start', { method: 'POST', body: { from, nonce } })
  window.location.assign(url)
}

/** Google came back to /auth/google: only a result started from THIS tab (same nonce) is accepted. */
export async function finishGoogleSignIn({ token, nonce }) {
  const expected = sessionStorage.getItem(GOOGLE_NONCE_KEY)
  sessionStorage.removeItem(GOOGLE_NONCE_KEY)
  if (!expected || nonce !== expected) throw new Error('This sign-in link was not started here. Please try again.')
  const { user } = await request('/api/auth/me', { token })
  return saveSession({ token, user })
}

/** Pricing page "Start for free": stores the plan and marks onboarding as done. */
export async function selectPlan(plan) {
  const { user } = await request('/api/auth/plan', { method: 'POST', body: { plan } })
  const auth = { ...getAuth(), plan: user.plan, onboarded: user.onboarded }
  setAuth(auth)
  return auth
}

export const fetchTracking = (params = {}) => request(`/api/tracking?${qs({ page: 1, limit: 20, ...params })}`)
export const fetchStats = () => request('/api/tracking/stats')
export const fetchActivity = (limit = 8) => request(`/api/tracking/activity?limit=${limit}`)
export const fetchFeed = (params = {}) => request(`/api/tracking/feed?${qs({ limit: 30, ...params })}`)
export const fetchInsights = () => request('/api/tracking/insights')
export const fetchOne = (id) => request(`/api/tracking/${id}`)
export const fetchLinks = (id) => request(`/api/tracking/${id}/links`)
export const fetchEvents = (id) => request(`/api/tracking/${id}/events`)
export const fetchContacts = (params = {}) => request(`/api/tracking/contacts?${qs({ page: 1, limit: 20, ...params })}`)
export const markSenderView = (id) => request(`/api/tracking/${id}/sender-view`, { method: 'POST', body: {} })
export const deleteTracking = (id) => request(`/api/tracking/${id}`, { method: 'DELETE' })
export const fetchGroup = (groupId) => request(`/api/tracking/groups/${groupId}`)
/** "Give permission" for users who unticked Gmail sending at sign-in. Google then returns to `returnTo`. */
export async function grantGmailPermission(returnTo) {
  const { url } = await request('/api/gmail/connect', { method: 'POST', body: { email: getAuth()?.email, returnTo } })
  window.location.assign(url)
}
