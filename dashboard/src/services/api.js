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

async function request(path, { method = 'GET', body } = {}) {
  const auth = getAuth()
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

export async function googleSignIn(credential) {
  return saveSession(await request('/api/auth/google', { method: 'POST', body: { credential } }))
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
export const fetchGmailStatus = () => request('/api/gmail/status')
export const connectGmail = () => request('/api/gmail/connect', { method: 'POST', body: { email: getAuth()?.email } })
export const disconnectGmail = () => request('/api/gmail/connect', { method: 'DELETE' })
