// Runs ONLY on the MailPulse dashboard origin (see manifest). It lets the dashboard sign the extension
// in with the same account, so users never have to log in twice (Connect Gmail -> Pricing -> Gmail).
// Messages are accepted only from this same window and origin.

const FROM_PAGE = 'mailpulse-dashboard'
const FROM_EXT = 'mailpulse-extension'

const reply = (type, extra = {}) => window.postMessage({ source: FROM_EXT, type, ...extra }, window.location.origin)

const PREF_KEYS = ['firstOpen', 'notOpened', 'multipleOpens', 'reopened', 'linkClicks']
const HOURS = [6, 12, 24, 48, 72]
const DEFAULT_PREFS = { firstOpen: true, notOpened: false, notOpenedHours: 24, multipleOpens: false, reopened: false, linkClicks: true }

const BOOL_KEYS = ['trackByDefault', 'showWidget', 'showComposeToggle', 'showSentMarks', 'showGmailToast']

async function readSettings() {
  const data = await chrome.storage.local.get([...BOOL_KEYS, 'notifPrefs'])
  const flags = Object.fromEntries(BOOL_KEYS.map((key) => [key, data[key] !== false]))
  return { ...flags, notifPrefs: { ...DEFAULT_PREFS, ...(data.notifPrefs || {}) } }
}

window.addEventListener('message', async (event) => {
  if (event.source !== window || event.origin !== window.location.origin) return
  const msg = event.data
  if (!msg || msg.source !== FROM_PAGE) return

  if (msg.type === 'PING') return reply('READY')

  // Dashboard Settings page. Only known booleans are written; nothing else in storage is touched.
  if (msg.type === 'GET_SETTINGS') {
    return reply('SETTINGS', { id: msg.id, ...(await readSettings()) })
  }

  if (msg.type === 'SET_SETTINGS') {
    const patch = {}
    for (const key of BOOL_KEYS) {
      if (typeof msg[key] === 'boolean') patch[key] = msg[key]
    }
    if (msg.notifPrefs && typeof msg.notifPrefs === 'object') {
      const { notifPrefs } = await chrome.storage.local.get('notifPrefs')
      const merged = { ...DEFAULT_PREFS, ...(notifPrefs || {}) }
      for (const key of PREF_KEYS) {
        if (typeof msg.notifPrefs[key] === 'boolean') merged[key] = msg.notifPrefs[key]
      }
      if (HOURS.includes(msg.notifPrefs.notOpenedHours)) merged.notOpenedHours = msg.notifPrefs.notOpenedHours
      patch.notifPrefs = merged
    }
    if (Object.keys(patch).length) await chrome.storage.local.set(patch)
    return reply('SETTINGS', { id: msg.id, ...(await readSettings()) })
  }

  if (msg.type === 'AUTH') {
    const { token, email } = msg.auth || {}
    if (typeof token !== 'string' || token.length < 20 || token.length > 4000) return
    if (typeof email !== 'string' || email.length > 254) return
    await chrome.storage.local.set({ auth: { token, email }, ...(msg.welcome ? { welcome: true } : {}) })
    return reply('AUTH_SAVED')
  }

  if (msg.type === 'LOGOUT') {
    await chrome.storage.local.remove('auth')
  }
})

reply('READY')
