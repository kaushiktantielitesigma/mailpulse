import {
  SEND_BUTTON,
  clearBanner,
  findComposeRoot,
  findInCompose,
  gmailBase,
  isTrackingOn,
  readCompose,
  readFromEmail,
  readFromName,
  readRecipients,
  showBanner,
} from './composeObserver.js'
import { hasPixel, injectPixel } from './pixelInjector.js'
import { collectLinks, linkifyText, rewriteLinks } from './linkRewriter.js'
import { buildGroupTemplate, groupBlocker } from './groupTemplate.js'
import { API_BASE_URL } from '../shared/api.js'

// Per compose window state. WeakMap -> no leaks, no token mixing between windows.
const states = new WeakMap()
const stateFor = (root) => {
  if (!states.has(root)) states.set(root, { processing: false, sendUntrackedOnce: false, groupSent: false })
  return states.get(root)
}

// Server answers meaning "nothing was sent, send the normal way instead".
const FALLBACK_CODES = new Set([
  'GMAIL_NOT_CONFIGURED',
  'GMAIL_NOT_CONNECTED',
  'GMAIL_ACCOUNT_MISMATCH',
  'GMAIL_TOKEN_FAILED',
  'GMAIL_SEND_FAILED',
  'NOT_A_GROUP',
  'BAD_TEMPLATE',
  'TOO_LARGE',
])

const ask = (message) =>
  new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (res) => {
      if (chrome.runtime.lastError) return reject(new Error('MailPulse extension was reloaded. Refresh Gmail.'))
      resolve(res)
    })
  })

async function requestTracking(recipient, subject, links, groupFallback) {
  const res = await ask({ type: 'CREATE_TRACKING', recipient, subject, links, groupFallback })
  if (!res?.ok) throw new Error(res?.error || 'Tracking failed')
  return res
}

// Programmatically press a Gmail button (Send, Discard draft).
function press(btn) {
  for (const type of ['mousedown', 'mouseup', 'click']) {
    btn.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }))
  }
}

/** Short message at the bottom of the Gmail page (the compose window may already be gone). */
function pageToast(text, tone = 'info', ms = 9000) {
  const el = document.createElement('div')
  el.textContent = text
  el.setAttribute('role', 'status')
  el.style.cssText = `position:fixed;left:24px;bottom:24px;z-index:2147483646;max-width:440px;padding:10px 14px;border-radius:8px;
    font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.18);
    ${tone === 'error' ? 'background:#fef2f2;color:#991b1b;' : 'background:#1f2937;color:#fff;'}`
  document.body.appendChild(el)
  setTimeout(() => el.remove(), ms)
}

const DISCARD = 'div[role="button"][aria-label^="Discard draft"], div[role="button"][data-tooltip^="Discard draft"]'

const nameOf = (r) => r.name || r.email

// Server codes that mean "the user has not given (this account) Gmail sending permission". Saved on the record so the
// dashboard can show a warning on that email.
const PERMISSION_FALLBACK = { GMAIL_NOT_CONNECTED: 'no_permission', GMAIL_ACCOUNT_MISMATCH: 'account_mismatch' }

// Once per page: tell the user why a group email was tracked as a whole.
let fallbackHintShown = false
function fallbackHint(code) {
  if (fallbackHintShown) return
  fallbackHintShown = true
  const why = {
    GMAIL_NOT_CONNECTED: 'Gmail permission was not given. Open this email in the MailPulse dashboard to allow it.',
    GMAIL_NOT_CONFIGURED: 'Per-recipient tracking is not set up on the MailPulse server.',
    GMAIL_ACCOUNT_MISMATCH: 'Gmail permission was given for a different Gmail account.',
  }[code]
  if (why) pageToast(`MailPulse tracked this email as a whole. ${why}`)
}

/**
 * Group email: one Gmail API copy per recipient, each with its own pixel. Resolves to
 * { sent: true } (done, draft discarded), or { sent: false, groupFallback } (nothing was sent; use the normal tracked
 * send; groupFallback says when it is because of missing Gmail permission).
 * Throws when it is unknown whether anything was sent (then nothing else is sent automatically).
 */
async function sendAsGroup(root, { body, subject }) {
  const recipients = readRecipients(root)
  const fromEmail = readFromEmail(root)
  console.info('[MailPulse] group check', { recipients, fromEmail, subject })
  const find = (sel) => findInCompose(root, sel)
  const blocker = groupBlocker({ root, body, subject, recipients, find }) || (fromEmail ? null : 'sender account not found')
  if (blocker) {
    console.info(`[MailPulse] sent as one tracked email (not per recipient): ${blocker}`)
    // Several recipients but not split: say why, so a "who opened" gap is never silent.
    if (recipients.length > 1) pageToast(`MailPulse tracked this email as a whole (${blocker}), so it cannot show which recipient opened it.`)
    return { sent: false }
  }

  const { html, links } = buildGroupTemplate(body, API_BASE_URL)
  showBanner(root, `MailPulse: sending to ${recipients.length} recipients…`, 'info')
  const payload = { subject, fromEmail, fromName: readFromName(root), gmailBase: gmailBase(), html, links, recipients }
  const res = await ask({ type: 'SEND_GROUP', payload })

  if (!res?.ok) {
    console.info('[MailPulse] group send not used:', res?.code, res?.error)
    if (FALLBACK_CODES.has(res?.code) || res?.status === 413) {
      fallbackHint(res?.code)
      if (!['GMAIL_NOT_CONNECTED', 'GMAIL_NOT_CONFIGURED', 'GMAIL_ACCOUNT_MISMATCH'].includes(res?.code)) {
        pageToast(`MailPulse tracked this email as a whole: ${res?.error || res?.code}`)
      }
      return { sent: false, groupFallback: PERMISSION_FALLBACK[res?.code] }
    }
    if (res?.code === 'NETWORK') {
      // The request may or may not have reached Gmail: never resend automatically.
      throw new Error('Could not reach the MailPulse server, so it is unknown whether the copies were sent. Check your Sent folder before sending again.')
    }
    throw new Error(res?.error || 'Group send failed.')
  }

  const { sent = [], failed = [] } = res.data
  stateFor(root).groupSent = true
  const discard = root.querySelector(DISCARD)
  if (discard) press(discard)
  else showBanner(root, 'MailPulse sent this email to every recipient. Close this draft without sending.', 'info')

  if (failed.length) {
    pageToast(
      `MailPulse sent to ${sent.map(nameOf).join(', ')}. NOT sent to ${failed.map(nameOf).join(', ')}: ${failed[0].error}. Send it to them again.`,
      'error',
      20000,
    )
  } else {
    pageToast(`Sent to ${sent.length} recipients. MailPulse will tell you who opens it.`)
  }
  return { sent: true }
}

/** Single tracked email (also the fallback for group emails): one pixel, then Gmail's own Send. */
async function sendTracked(sendBtn, { body, subject, recipient }, groupFallback) {
  // Link click tracking: swap the web links for MailPulse redirect URLs (links stay visually unchanged).
  linkifyText(body) // Gmail would link typed/pasted addresses after Send anyway; doing it now lets us track them
  const links = collectLinks(body, API_BASE_URL)
  const { pixelUrl, linkUrls } = await requestTracking(recipient, subject, links, groupFallback)
  if (links.length && linkUrls?.length) rewriteLinks(body, linkUrls)
  if (!injectPixel(body, pixelUrl)) throw new Error('Could not insert the tracking pixel.')
  press(sendBtn) // pixel is now present -> our handler lets this one through
}

/**
 * Called in the capture phase, BEFORE Gmail's own handlers.
 * Returns true if we took over the event (and will re-fire Send ourselves).
 */
function intercept(root, sendBtn, event) {
  if (!root || !sendBtn) return false
  const state = stateFor(root)
  const compose = readCompose(root)

  if (state.groupSent) {
    // Copies already went out through MailPulse: sending the draft too would deliver it twice.
    event.preventDefault()
    event.stopImmediatePropagation()
    showBanner(root, 'MailPulse already sent this email to every recipient. Discard this draft.', 'info')
    return true
  }
  if (!isTrackingOn(root)) return false // tracking off: leave the email completely untouched
  if (hasPixel(compose.body)) return false // pixel already inserted: let Gmail send
  if (state.sendUntrackedOnce) {
    // User saw the failure message and clicked Send again on purpose.
    state.sendUntrackedOnce = false
    return false
  }

  event.preventDefault()
  event.stopImmediatePropagation()
  if (state.processing) return true // double click / double Ctrl+Enter

  state.processing = true
  clearBanner(root)
  ;(async () => {
    try {
      if (!compose.body) throw new Error('Plain-text compose mode is not supported for tracking.')
      const outcome = await sendAsGroup(root, compose)
      if (outcome.sent) {
        state.processing = false
        return
      }
      clearBanner(root)
      await sendTracked(sendBtn, compose, outcome.groupFallback)
      state.processing = false
    } catch (err) {
      state.processing = false
      state.sendUntrackedOnce = true
      // No fake success: tell the user, and let them decide.
      showBanner(
        root,
        `MailPulse could not track this email: ${err.message} Click Send again to send it WITHOUT tracking, or untick MailPulse.`,
      )
    }
  })()
  return true
}

export function installSendHandlers() {
  document.addEventListener(
    'click',
    (e) => {
      const btn = e.target instanceof Element ? e.target.closest(SEND_BUTTON) : null
      if (btn) intercept(findComposeRoot(btn), btn, e)
    },
    true,
  )

  // Ctrl/Cmd+Enter. Routed through the same path; verify it on your Gmail before relying on it.
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return
      const root = findComposeRoot(e.target)
      const btn = root?.querySelector(SEND_BUTTON)
      if (root && btn) intercept(root, btn, e)
    },
    true,
  )
}
