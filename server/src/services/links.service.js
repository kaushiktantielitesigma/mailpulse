import { config } from '../config/env.js'

export const MAX_LINKS_PER_EMAIL = 30
const MAX_URL_LENGTH = 2048

/**
 * Only plain web links are ever tracked. Anything else (javascript:, data:, mailto:, relative links, links with
 * credentials, links back to this server) is skipped silently so a send is never blocked by an odd link.
 */
export function normalizeLinkUrl(raw) {
  if (typeof raw !== 'string' || raw.length > MAX_URL_LENGTH) return null
  let u
  try {
    u = new URL(raw.trim())
  } catch {
    return null
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
  if (u.username || u.password) return null
  try {
    if (u.host === new URL(config.apiBaseUrl).host) return null // would redirect to ourselves
  } catch {
    /* apiBaseUrl is validated at boot; ignore */
  }
  const href = u.href
  return href.length <= MAX_URL_LENGTH ? href : null
}

/** Valid, de-duplicated links (first label wins), capped. */
export function sanitizeLinks(links = []) {
  const seen = new Map()
  for (const l of links) {
    const url = normalizeLinkUrl(l?.url)
    if (url && !seen.has(url)) seen.set(url, { url, label: String(l.label ?? '').trim().slice(0, 200) })
    if (seen.size >= MAX_LINKS_PER_EMAIL) break
  }
  return [...seen.values()]
}
