// Link click tracking, compose side: find the web links in the message body before sending and point
// them at MailPulse redirect URLs returned by the server. Pure DOM/string code (no chrome.* calls) so it
// can be unit tested.

export const ORIGINAL_ATTR = 'data-mailpulse-original'
const MAX_LINKS = 30
const MAX_URL_LENGTH = 2048
// Gmail's own pages (never useful or safe to route through a redirect).
const SKIP_HOSTS = new Set(['mail.google.com'])

/** Canonical form used on both sides, so "https://a.com" and "https://a.com/" match the server's copy. */
export function normalizeUrl(raw) {
  if (typeof raw !== 'string' || !raw || raw.length > MAX_URL_LENGTH) return null
  let u
  try {
    u = new URL(raw.trim())
  } catch {
    return null // relative links, "#anchor", malformed
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null // mailto:, tel:, javascript:, data: …
  if (u.username || u.password) return null
  if (SKIP_HOSTS.has(u.host)) return null
  return u.href.length <= MAX_URL_LENGTH ? u.href : null
}

const anchorsOf = (body) => [...(body?.querySelectorAll?.('a[href]') ?? [])]

/**
 * Links to track in this message: [{ url, label }], unique by URL, capped. Links that already go through
 * MailPulse (`apiBase`/l/…) or were rewritten before are skipped.
 */
export function collectLinks(body, apiBase = '') {
  const found = new Map()
  for (const a of anchorsOf(body)) {
    if (a.getAttribute(ORIGINAL_ATTR)) continue
    const href = a.getAttribute('href') || ''
    if (apiBase && href.startsWith(`${apiBase}/l/`)) continue
    const url = normalizeUrl(href)
    if (!url || found.has(url)) continue
    found.set(url, { url, label: (a.textContent || '').trim().slice(0, 200) })
    if (found.size >= MAX_LINKS) break
  }
  return [...found.values()]
}

/**
 * Points each tracked anchor at its redirect URL. The visible text is not touched. `linkUrls` is the server's
 * answer: [{ url, trackedUrl }]. Returns how many anchors were rewritten.
 */
export function rewriteLinks(body, linkUrls = []) {
  const map = new Map()
  for (const l of linkUrls) {
    const key = normalizeUrl(l?.url)
    if (key && typeof l.trackedUrl === 'string') map.set(key, l.trackedUrl)
  }
  let count = 0
  for (const a of anchorsOf(body)) {
    if (a.getAttribute(ORIGINAL_ATTR)) continue
    const original = a.getAttribute('href') || ''
    const tracked = map.get(normalizeUrl(original))
    if (!tracked) continue
    a.setAttribute(ORIGINAL_ATTR, original)
    a.setAttribute('href', tracked)
    a.removeAttribute('data-saferedirecturl') // Gmail's cached google.com/url wrapper would bypass us
    count++
  }
  return count
}
