// Talks to the MailPulse Chrome extension through a content script that the extension injects into
// THIS page (see extension/src/content/dashboardBridge.js). Same-window postMessage only: no
// extension id is needed, and nothing is sent anywhere else.

const FROM_PAGE = 'mailpulse-dashboard'
const FROM_EXT = 'mailpulse-extension'

const post = (message) => window.postMessage({ source: FROM_PAGE, ...message }, window.location.origin)

/** Signs the extension in with the same account (token + onboarding state). */
export const sendAuthToExtension = (auth, { welcome = false } = {}) => post({ type: 'AUTH', auth, welcome })
export const sendLogoutToExtension = () => post({ type: 'LOGOUT' })

/** Calls back with true as soon as the extension answers (it is installed and active on this page). */
export function detectExtension(cb) {
  const onMessage = (event) => {
    if (event.source !== window || event.origin !== window.location.origin) return
    if (event.data?.source === FROM_EXT && event.data.type === 'READY') cb(true)
  }
  window.addEventListener('message', onMessage)
  post({ type: 'PING' })
  return () => window.removeEventListener('message', onMessage)
}
