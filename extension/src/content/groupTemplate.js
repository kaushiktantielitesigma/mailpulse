// Group tracking, compose side. Turns the compose body into ONE html template with placeholders; the server
// swaps them per recipient (own pixel, own link tokens) and sends one Gmail API copy to each recipient.
// Pure DOM code (no chrome.* calls) so it can be unit tested. The live compose body is never modified.

import { ORIGINAL_ATTR, collectLinks, linkifyText, normalizeUrl } from './linkRewriter.js'
import { PIXEL_ATTR } from './pixelInjector.js'

// Must match server/src/controllers/group.controller.js
export const PIXEL_PLACEHOLDER = 'https://mailpulse.invalid/p.gif'
export const linkPlaceholder = (i) => `https://mailpulse.invalid/l/${i}?mp=1`
export const MAX_GROUP_RECIPIENTS = 20

/**
 * Why this email cannot go out as separate copies (then it is sent the normal way, tracked as a whole),
 * or null when group tracking can handle it. Version 1 limits: no attachments, no pasted/inline images,
 * no replies/forwards (Gmail adds the quoted thread itself, which an API copy would lose).
 */
export function groupBlocker({ root, body, subject, recipients, find }) {
  if (!body) return 'plain-text compose'
  if (recipients.length < 2) return 'single recipient'
  if (recipients.length > MAX_GROUP_RECIPIENTS) return `more than ${MAX_GROUP_RECIPIENTS} recipients`
  if (/^\s*(re|fwd?|fw)\s*:/i.test(subject || '')) return 'reply or forward'
  // Gmail keeps the subject and recipient fields ABOVE the element that holds body + Send, so the caller
  // passes a finder that also looks a few levels up (see composeObserver.queryAll).
  const findOne = find || ((sel) => root?.querySelector?.(sel) ?? null)
  const subjectInput = findOne('input[name="subjectbox"]')
  if (!subjectInput || subjectInput.offsetParent === null) return 'reply in a thread'
  if (findOne('input[name="attach"], [download_url], div[aria-label^="Attachment"], div[aria-label^="Attachments"]')) {
    return 'attachments'
  }
  for (const img of body.querySelectorAll('img')) {
    if (img.hasAttribute(PIXEL_ATTR)) continue
    const src = img.getAttribute('src') || ''
    let host = ''
    try {
      host = new URL(src).host
    } catch {
      return 'inline image'
    }
    if (!/^https?:/i.test(src) || host === 'mail.google.com') return 'inline image'
  }
  return null
}

/** { html, links } for the server. `links[i]` is what linkPlaceholder(i) stands for. */
export function buildGroupTemplate(body, apiBase = '') {
  const clone = body.cloneNode(true)
  clone.querySelectorAll(`img[${PIXEL_ATTR}]`).forEach((n) => n.remove())

  linkifyText(clone) // typed/pasted addresses that Gmail has not turned into links yet
  const links = collectLinks(clone, apiBase)
  const index = new Map(links.map((l, i) => [l.url, i]))
  for (const a of clone.querySelectorAll('a[href]')) {
    if (a.getAttribute(ORIGINAL_ATTR)) continue
    const i = index.get(normalizeUrl(a.getAttribute('href') || ''))
    if (i === undefined) continue
    a.setAttribute('href', linkPlaceholder(i))
    a.removeAttribute('data-saferedirecturl') // Gmail's cached google.com/url wrapper would bypass the redirect
  }

  const doc = clone.ownerDocument
  const pixel = doc.createElement('img')
  pixel.setAttribute('src', PIXEL_PLACEHOLDER)
  pixel.setAttribute('width', '1')
  pixel.setAttribute('height', '1')
  pixel.setAttribute('alt', '')
  pixel.setAttribute('style', 'display:block;width:1px;height:1px;border:0;opacity:0;')
  clone.appendChild(pixel)

  // Compose-only attributes are dropped; the visible content is untouched.
  clone.querySelectorAll('[contenteditable], [g_editable]').forEach((n) => {
    n.removeAttribute('contenteditable')
    n.removeAttribute('g_editable')
  })
  return { html: `<div dir="ltr">${clone.innerHTML}</div>`, links }
}
