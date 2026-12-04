// Talks to the MailPulse Chrome extension through a content script that the extension injects into
// THIS page (see extension/src/content/dashboardBridge.js). Same-window postMessage only: no
// extension id is needed, and nothing is sent anywhere else.

const FROM_PAGE = 'mailpulse-dashboard'
const FROM_EXT = 'mailpulse-extension'

const post = (message) => window.postMessage({ source: FROM_PAGE, ...message }, window.location.origin)

/** Signs the extension in with the same account (token + onboarding state). */
export const sendAuthToExtension = (auth, { welcome = false } = {}) => post({ type: 'AUTH', auth, welcome })
export const sendLogoutToExtension = () => post({ type: 'LOGOUT' })

/** Reads or updates the extension's Gmail switches. Resolves null when the extension is not on this page. */
function askExtension(message, timeout = 800) {
  const id = Math.random().toString(36).slice(2)
  return new Promise((resolve) => {
    const timer = setTimeout(() => finish(null), timeout)
    function onMessage(event) {
      if (event.source !== window || event.origin !== window.location.origin) return
      const data = event.data
      if (!data || data.source !== FROM_EXT || data.type !== 'SETTINGS' || data.id !== id) return
      finish(data)
    }
    function finish(value) {
      clearTimeout(timer)
      window.removeEventListener('message', onMessage)
      resolve(value)
    }
    window.addEventListener('message', onMessage)
    post({ ...message, id })
  })
}

export const getExtensionSettings = () => askExtension({ type: 'GET_SETTINGS' })
export const setExtensionSettings = (patch) => askExtension({ type: 'SET_SETTINGS', ...patch })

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
