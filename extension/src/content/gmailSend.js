import { injectPixel } from './pixelInjector.js'
import { rewriteLinks } from './linkRewriter.js'

/** Build personalized HTML for one recipient without mutating the live compose DOM. */
export function personalizeBodyHtml(sourceHtml, pixelUrl, linkUrls = []) {
  const doc = new DOMParser().parseFromString(`<div id="mp-root">${sourceHtml}</div>`, 'text/html')
  const root = doc.getElementById('mp-root')
  if (!root) return sourceHtml
  if (linkUrls?.length) rewriteLinks(root, linkUrls)
  // Allow pixel even if a leftover attribute exists in the template clone.
  root.querySelectorAll('img[data-mailpulse-pixel]').forEach((n) => n.remove())
  injectPixel(root, pixelUrl)
  return root.innerHTML
}

function encodeBase64Url(str) {
  const bytes = new TextEncoder().encode(str)
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function encodeSubject(subject) {
  const s = subject || ''
  if (/^[\x20-\x7E]*$/.test(s)) return s
  // RFC 2047 UTF-8 Base64 for non-ASCII subjects.
  const b64 = btoa(unescape(encodeURIComponent(s)))
  return `=?UTF-8?B?${b64}?=`
}

/** RFC 2822 message: one delivery target only (Option A). BCC never appears in others' copies. */
export function buildMimeMessage({ to, subject, html }) {
  const headers = [
    `To: ${to}`,
    `Subject: ${encodeSubject(subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
  ]
  return `${headers.join('\r\n')}\r\n\r\n${html}`
}

export async function getGmailAccessToken() {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: 'GET_GMAIL_TOKEN' }, (res) => {
      if (chrome.runtime.lastError) return reject(new Error('MailPulse extension was reloaded. Refresh Gmail.'))
      if (!res?.ok) return reject(new Error(res?.error || 'Gmail send permission is required for multi-recipient tracking.'))
      resolve(res.token)
    })
  })
}

/** Send one personalized message via Gmail API. */
export async function sendViaGmailApi({ accessToken, to, subject, html }) {
  const raw = encodeBase64Url(buildMimeMessage({ to, subject, html }))
  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw }),
  })
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    const msg = data?.error?.message || `Gmail API send failed (${res.status})`
    throw new Error(msg)
  }
  return res.json()
}

/** Best-effort close of the compose window after API sends (avoid a second native Send). */
export function discardCompose(root) {
  const discard =
    root.querySelector('div[role="button"][aria-label*="Discard"], div[role="button"][data-tooltip*="Discard"]') ||
    root.querySelector('img[aria-label*="Discard"]')?.closest('div[role="button"]')
  if (discard) {
    discard.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
    return true
  }
  // Fallback: clear body so a mistaken re-send is empty (still not ideal).
  const body = root.querySelector(
    'div[contenteditable="true"][aria-label="Message Body"], div[contenteditable="true"][g_editable="true"]',
  )
  if (body) body.innerHTML = ''
  return false
}
