// Finds Gmail compose windows (popup, full-screen and inline reply) and adds a
// per-compose "MailPulse tracking" toggle next to the Send button.
// Gmail's DOM changes over time: all selectors live here so they are easy to adjust.

import { CHECK, CHECK_SHIFT } from '../shared/mark.js'

export const SEND_BUTTON =
  'div[role="button"][data-tooltip^="Send"], div[role="button"][aria-label^="Send"]'
export const BODY = 'div[contenteditable="true"][aria-label="Message Body"], div[contenteditable="true"][g_editable="true"]'

const TOGGLE_CLASS = 'mailpulse-toggle'
const BANNER_CLASS = 'mailpulse-banner'

/** Nearest ancestor of `el` that contains a message body = that compose window. */
export function findComposeRoot(el) {
  let node = el instanceof Element ? el : null
  while (node && node !== document.body) {
    if (node.querySelector(BODY)) return node
    node = node.parentElement
  }
  return null
}

// Query inside the compose root; if Gmail keeps the field slightly outside our detected root,
// climb a few levels (never into an ancestor that holds more than one compose body).
function queryAll(root, selector) {
  let node = root
  for (let i = 0; i < 4 && node && node !== document.body; i++) {
    if (node.querySelectorAll(BODY).length > 1) break
    const found = node.querySelectorAll(selector)
    if (found.length) return [...found]
    node = node.parentElement
  }
  return []
}

const EMAIL_RE = /[^\s<>,;"']+@[^\s<>,;"']+\.[^\s<>,;"']+/g

function emailsFromNodes(nodes) {
  const out = []
  for (const n of nodes) {
    const attr = n.getAttribute?.('data-hovercard-id') || n.getAttribute?.('email')
    if (attr && attr.includes('@')) out.push(attr.toLowerCase())
    const value = n.value || ''
    ;(value.match(EMAIL_RE) || []).forEach((s) => out.push(s.toLowerCase()))
  }
  return out
}

function chipType(node) {
  let el = node
  for (let i = 0; i < 8 && el; i++) {
    const label = (el.getAttribute?.('aria-label') || '').toLowerCase()
    const name = (el.getAttribute?.('name') || '').toLowerCase()
    if (label.startsWith('bcc') || name === 'bcc') return 'bcc'
    if (label.startsWith('cc') || name === 'cc') return 'cc'
    if (label.startsWith('to') || name === 'to') return 'to'
    const text = (el.firstElementChild?.textContent || el.textContent || '').trim().toLowerCase()
    if (text === 'bcc' || text.startsWith('bcc')) return 'bcc'
    if (text === 'cc' || text.startsWith('cc')) return 'cc'
    el = el.parentElement
  }
  return 'to'
}

/**
 * Structured To / Cc / Bcc from the compose window. BCC addresses stay typed as bcc
 * so personalized sends never put them in another recipient's headers.
 */
export function readRecipientsStructured(root) {
  const seen = new Set()
  const list = []
  const push = (email, type) => {
    const key = String(email || '').toLowerCase()
    if (!key.includes('@') || seen.has(key)) return
    seen.add(key)
    list.push({ email: key, type })
  }

  for (const email of emailsFromNodes(
    queryAll(root, 'input[name="to"], textarea[name="to"], input[aria-label^="To"], textarea[aria-label^="To"]'),
  )) {
    push(email, 'to')
  }
  for (const email of emailsFromNodes(
    queryAll(root, 'input[name="cc"], textarea[name="cc"], input[aria-label^="Cc"], textarea[aria-label^="Cc"]'),
  )) {
    push(email, 'cc')
  }
  for (const email of emailsFromNodes(
    queryAll(root, 'input[name="bcc"], textarea[name="bcc"], input[aria-label^="Bcc"], textarea[aria-label^="Bcc"]'),
  )) {
    push(email, 'bcc')
  }

  queryAll(root, '[data-hovercard-id*="@"], span[email], [email]').forEach((n) => {
    const email = (n.getAttribute('data-hovercard-id') || n.getAttribute('email') || '').toLowerCase()
    push(email, chipType(n))
  })

  return list
}

export function readCompose(root) {
  const body = root.querySelector(BODY)

  const subject =
    queryAll(root, 'input[name="subjectbox"], input[aria-label="Subject"]').find((n) => n.value)
      ?.value ||
    root.closest('.nH')?.querySelector('h2.hP')?.textContent ||
    ''

  const structured = readRecipientsStructured(root)
  // Fallback: flat chip scrape when structured detection finds nothing.
  if (!structured.length) {
    const recipients = new Set()
    queryAll(root, 'input[name="to"], textarea[name="to"]').forEach((n) => {
      ;(n.value.match(EMAIL_RE) || []).forEach((s) => recipients.add(s.toLowerCase()))
    })
    queryAll(root, '[data-hovercard-id*="@"], span[email], [email]').forEach((n) => {
      const email = n.getAttribute('data-hovercard-id') || n.getAttribute('email')
      if (email && email.includes('@')) recipients.add(email.toLowerCase())
    })
    queryAll(root, 'input[aria-label^="To"], textarea[aria-label^="To"]').forEach((n) => {
      ;(n.value.match(EMAIL_RE) || []).forEach((s) => recipients.add(s.toLowerCase()))
    })
    return {
      body,
      subject: subject.trim(),
      recipient: [...recipients].join(', '),
      recipients: [...recipients].map((email) => ({ email, type: 'to' })),
    }
  }

  return {
    body,
    subject: subject.trim(),
    recipient: structured.map((r) => r.email).join(', '),
    recipients: structured,
  }
}

export function isTrackingOn(root) {
  // Switch hidden: follow the saved default instead of a checkbox that is not on screen.
  if (root.dataset.mailpulseSilent) return root.dataset.mailpulseSilent !== 'off'
  const input = root.querySelector(`.${TOGGLE_CLASS} input`)
  return !input || input.checked
}

export function showBanner(root, text) {
  clearBanner(root)
  const banner = document.createElement('div')
  banner.className = BANNER_CLASS
  banner.textContent = text
  banner.style.cssText =
    'margin:6px 12px;padding:6px 10px;border-radius:6px;background:#fef2f2;color:#991b1b;font:12px system-ui,sans-serif;'
  const toggle = root.querySelector(`.${TOGGLE_CLASS}`)
  const host = toggle?.parentElement?.closest('table, div') || root
  host.insertAdjacentElement('afterend', banner)
}

export function clearBanner(root) {
  root.querySelectorAll(`.${BANNER_CLASS}`).forEach((n) => n.remove())
}

// One stylesheet for every compose toggle. Everything is scoped under .mailpulse-toggle and resets
// the properties Gmail's blue Send group could otherwise leak into it.
function injectToggleStyles() {
  if (document.getElementById('mailpulse-toggle-styles')) return
  const style = document.createElement('style')
  style.id = 'mailpulse-toggle-styles'
  style.textContent = `
    .mailpulse-toggle{display:inline-flex;align-items:center;gap:6px;margin:0 10px 0 0;padding:4px 8px 4px 8px;
      border:1px solid #dadce0;border-radius:999px;background:#fff;box-shadow:none;color:#5f6368;
      font:500 12px/1 'Google Sans',system-ui,sans-serif;cursor:pointer;user-select:none;white-space:nowrap;vertical-align:middle;position:relative}
    .mailpulse-toggle:hover{background:#f6f8fc}
    .mailpulse-toggle input{position:absolute;opacity:0;width:0;height:0;margin:0;pointer-events:none}
    .mailpulse-toggle .mp-icon{display:inline-flex;color:#9aa0a6}
    .mailpulse-toggle .mp-text{color:#5f6368}
    .mailpulse-toggle .mp-track{position:relative;width:26px;height:14px;border-radius:999px;background:#bdc1c6;transition:background .15s}
    .mailpulse-toggle .mp-track::after{content:'';position:absolute;top:2px;left:2px;width:10px;height:10px;border-radius:50%;background:#fff;transition:transform .15s}
    .mailpulse-toggle input:checked ~ .mp-icon{color:#1a56db}
    .mailpulse-toggle input:checked ~ .mp-text{color:#1e40af}
    .mailpulse-toggle input:checked ~ .mp-track{background:#1a56db}
    .mailpulse-toggle input:checked ~ .mp-track::after{transform:translateX(12px)}
  `
  document.head.appendChild(style)
}

let showToggle = true
let trackDefault = true

function loadComposeFlags() {
  try {
    chrome.storage.local.get(['showComposeToggle', 'trackByDefault'], (d) => {
      showToggle = d.showComposeToggle !== false
      trackDefault = d.trackByDefault !== false
      document.querySelectorAll(SEND_BUTTON).forEach(decorate)
    })
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || (!changes.showComposeToggle && !changes.trackByDefault)) return
      if (changes.showComposeToggle) showToggle = changes.showComposeToggle.newValue !== false
      if (changes.trackByDefault) trackDefault = changes.trackByDefault.newValue !== false
      document.querySelectorAll(SEND_BUTTON).forEach(decorate)
    })
  } catch {
    /* extension context gone */
  }
}

function decorate(sendBtn) {
  const root = findComposeRoot(sendBtn)
  if (!root) return
  const existing = root.querySelector(`.${TOGGLE_CLASS}`)
  if (!showToggle) {
    existing?.remove()
    delete sendBtn.dataset.mailpulse
    root.dataset.mailpulseSilent = trackDefault ? 'on' : 'off'
    return
  }
  delete root.dataset.mailpulseSilent
  if (sendBtn.dataset.mailpulse || existing) return
  sendBtn.dataset.mailpulse = '1'

  const label = document.createElement('label')
  label.className = TOGGLE_CLASS
  label.title = 'MailPulse: detect when this email is opened (approximate). Click to turn on/off for this email.'
  injectToggleStyles()
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.checked = trackDefault
  input.addEventListener('change', () => clearBanner(root))
  const icon = document.createElement('span')
  icon.className = 'mp-icon'
  icon.innerHTML =
    `<svg width="18" height="10" viewBox="0 0 21 11" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${CHECK}"/><path d="${CHECK}" transform="translate(${CHECK_SHIFT} 0)"/></svg>`
  const text = document.createElement('span')
  text.className = 'mp-text'
  text.textContent = 'MailPulse'
  const track = document.createElement('span')
  track.className = 'mp-track'
  label.append(input, icon, text, track)
  // Insert OUTSIDE Gmail's Send split-button group (Send + dropdown arrow), so the group keeps its
  // own blue pill look. Fall back to just before the button if the group has no parent.
  const group = sendBtn.parentElement
  if (group?.parentElement && group.parentElement !== root) {
    group.parentElement.insertBefore(label, group)
  } else {
    sendBtn.before(label)
  }
}

export function observeComposeWindows() {
  loadComposeFlags()
  const scan = () => document.querySelectorAll(SEND_BUTTON).forEach(decorate)
  scan()
  new MutationObserver(scan).observe(document.body, { childList: true, subtree: true })
}
