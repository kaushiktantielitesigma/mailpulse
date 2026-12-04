import { getAuth } from './services/api.js'

// Remembers when the user last looked at "Latest activity", so newer opens can be flagged as new.
const key = () => `mailpulse_seen_opens_at:${getAuth()?.email || ''}`

export function getSeenAt() {
  let v = localStorage.getItem(key())
  if (!v) {
    v = new Date().toISOString()
    localStorage.setItem(key(), v)
  }
  return v
}

export function markSeen() {
  const v = new Date().toISOString()
  localStorage.setItem(key(), v)
  return v
}
