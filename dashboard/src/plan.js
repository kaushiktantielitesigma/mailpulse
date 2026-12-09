import { getAuth } from './services/api.js'

/** Paid plans unlock who-opened, open counts, and link click tracking. */
export function isProPlan(plan = getAuth()?.plan) {
  const p = String(plan || 'free').toLowerCase()
  return p === 'pro' || p === 'team'
}

export function currentPlan() {
  return String(getAuth()?.plan || 'free').toLowerCase()
}
