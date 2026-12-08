import {
  SEND_BUTTON,
  clearBanner,
  findComposeRoot,
  isTrackingOn,
  readCompose,
  showBanner,
} from './composeObserver.js'
import { hasPixel, injectPixel } from './pixelInjector.js'
import { collectLinks, rewriteLinks } from './linkRewriter.js'
import { API_BASE_URL } from '../shared/api.js'

// Per compose window state. WeakMap -> no leaks, no token mixing between windows.
const states = new WeakMap()
const stateFor = (root) => {
  if (!states.has(root)) states.set(root, { processing: false, sendUntrackedOnce: false })
  return states.get(root)
}

function requestTracking(recipient, subject, links, recipients) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(
      {
        type: 'CREATE_TRACKING',
        recipient,
        subject,
        links,
        recipients,
        // Always shared pixel on Send — normal Gmail behavior, no Google OAuth popup.
        sharedPixel: true,
      },
      (res) => {
        if (chrome.runtime.lastError) return reject(new Error('MailPulse extension was reloaded. Refresh Gmail.'))
        if (!res?.ok) return reject(new Error(res?.error || 'Tracking failed'))
        resolve(res)
      },
    )
  })
}

// Programmatically press Send after the pixel has been inserted.
function fireSend(btn) {
  for (const type of ['mousedown', 'mouseup', 'click']) {
    btn.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }))
  }
}

/**
 * Called in the capture phase, BEFORE Gmail's own handlers.
 * Returns true if we took over the event (and will re-fire Send ourselves).
 */
function intercept(root, sendBtn, event) {
  if (!root || !sendBtn) return false
  const state = stateFor(root)
  const { body, subject, recipient, recipients } = readCompose(root)

  if (!isTrackingOn(root)) return false // tracking off: leave the email completely untouched
  if (hasPixel(body)) return false // pixel already inserted: let Gmail send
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
      if (!body) throw new Error('Plain-text compose mode is not supported for tracking.')
      const links = collectLinks(body, API_BASE_URL)
      const people = recipients?.length
        ? recipients
        : recipient
          ? [{ email: recipient.split(',')[0].trim(), type: 'to' }]
          : []
      const tracking = await requestTracking(recipient, subject, links, people)

      // Native Gmail Send only — one shared pixel/links for To/CC/BCC (no Google sign-in popup).
      const pixelUrl = tracking.pixelUrl || tracking.recipients?.[0]?.pixelUrl
      const linkUrls = tracking.linkUrls || tracking.recipients?.[0]?.linkUrls || []
      if (links.length && linkUrls?.length) rewriteLinks(body, linkUrls)
      if (!pixelUrl || !injectPixel(body, pixelUrl)) throw new Error('Could not insert the tracking pixel.')
      state.processing = false
      fireSend(sendBtn)
    } catch (err) {
      state.processing = false
      state.sendUntrackedOnce = true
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
