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

function requestTracking(recipient, subject, links) {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage({ type: 'CREATE_TRACKING', recipient, subject, links }, (res) => {
      if (chrome.runtime.lastError) return reject(new Error('MailPulse extension was reloaded. Refresh Gmail.'))
      if (!res?.ok) return reject(new Error(res?.error || 'Tracking failed'))
      resolve(res)
    })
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
  const { body, subject, recipient } = readCompose(root)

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
      // Link click tracking: swap the web links for MailPulse redirect URLs (links stay visually unchanged).
      const links = collectLinks(body, API_BASE_URL)
      const { pixelUrl, linkUrls } = await requestTracking(recipient, subject, links)
      if (links.length && linkUrls?.length) rewriteLinks(body, linkUrls)
      if (!injectPixel(body, pixelUrl)) throw new Error('Could not insert the tracking pixel.')
      state.processing = false
      fireSend(sendBtn) // pixel is now present -> our handler lets this one through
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
