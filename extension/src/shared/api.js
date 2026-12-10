export const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000').replace(/\/+$/, '')
export const DASHBOARD_URL = import.meta.env.VITE_DASHBOARD_URL || 'http://localhost:5173'

export async function getAuth() {
  const { auth } = await chrome.storage.local.get('auth')
  return auth || null
}

export async function setAuth(auth) {
  await chrome.storage.local.set({ auth })
}

export async function clearAuth() {
  await chrome.storage.local.remove('auth')
}

async function request(path, { method = 'GET', body, token } = {}) {
  let res
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    const err = new Error('Cannot reach the MailPulse server')
    err.code = 'NETWORK'
    throw err
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(
      data.details?.[0]?.message || data.error || `Request failed (${res.status})`,
    )
    err.status = res.status
    if (data.code) err.code = data.code
    err.data = data
    throw err
  }
  return data
}

export async function authenticate(mode, email, password) {
  const data = await request(`/api/auth/${mode === 'register' ? 'register' : 'login'}`, {
    method: 'POST',
    body: { email, password },
  })
  await setAuth({ token: data.token, email: data.user.email })
  return data.user
}

/** Authenticated GET helper. Clears the session on 401. */
export async function authedGet(path) {
  const auth = await getAuth()
  if (!auth?.token) {
    throw Object.assign(new Error('Not signed in to MailPulse.'), { code: 'NOT_SIGNED_IN' })
  }
  try {
    return await request(path, { token: auth.token })
  } catch (err) {
    if (err.status === 401) {
      await clearAuth()
      err.code = 'NOT_SIGNED_IN'
    }
    throw err
  }
}

/** Stats + latest opens + recent emails, in one call. */
export const getOverview = () => authedGet('/api/tracking/overview')

/** Saves the Gmail message link of a sent email (owner only; the server accepts only mail.google.com URLs). */
export async function saveGmailLink(trackingId, { base, messageId }) {
  const auth = await getAuth()
  if (!auth?.token) throw Object.assign(new Error('Not signed in.'), { code: 'NOT_SIGNED_IN' })
  return request(`/api/tracking/${encodeURIComponent(trackingId)}/gmail-link`, {
    method: 'POST',
    body: { base, messageId },
    token: auth.token,
  })
}

/** The owner is reading (heartbeat) or has left (closing) their own sent email; the server ignores pixel loads meanwhile. */
export async function markSenderView(trackingId, { closing = false } = {}) {
  const auth = await getAuth()
  if (!auth?.token) throw Object.assign(new Error('Not signed in.'), { code: 'NOT_SIGNED_IN' })
  return request(`/api/tracking/${encodeURIComponent(trackingId)}/sender-view`, {
    method: 'POST',
    body: closing ? { closing: true } : {},
    token: auth.token,
  })
}

/** Creates the tracking record. Throws if not signed in or the API fails. */
export async function createTracking({ recipient, subject, links = [], groupFallback }) {
  const auth = await getAuth()
  if (!auth?.token) {
    const err = new Error('Not signed in to MailPulse. Click the extension icon to sign in.')
    err.code = 'NOT_SIGNED_IN'
    throw err
  }
  try {
    return await request('/api/tracking', { method: 'POST', body: { recipient, subject, links, groupFallback }, token: auth.token })
  } catch (err) {
    if (err.status === 401) {
      await clearAuth()
      err.code = 'NOT_SIGNED_IN'
      err.message = 'MailPulse session expired. Click the extension icon to sign in again.'
    }
    throw err
  }
}

/** Group email: the server sends one Gmail API copy per recipient, each with its own pixel. */
export async function sendGroup(payload) {
  const auth = await getAuth()
  if (!auth?.token) throw Object.assign(new Error('Not signed in to MailPulse.'), { code: 'NOT_SIGNED_IN' })
  try {
    return await request('/api/tracking/group/send', { method: 'POST', body: payload, token: auth.token })
  } catch (err) {
    if (err.status === 401) {
      await clearAuth()
      err.code = 'NOT_SIGNED_IN'
      err.message = 'MailPulse session expired. Click the extension icon to sign in again.'
    }
    if (err.status === 413) err.code = 'TOO_LARGE'
    throw err
  }
}
