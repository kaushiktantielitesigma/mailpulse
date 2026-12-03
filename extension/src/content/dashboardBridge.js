// Runs ONLY on the MailPulse dashboard origin (see manifest). It lets the dashboard sign the extension
// in with the same account, so users never have to log in twice (Connect Gmail -> Pricing -> Gmail).
// Messages are accepted only from this same window and origin.

const FROM_PAGE = 'mailpulse-dashboard'
const FROM_EXT = 'mailpulse-extension'

const reply = (type) => window.postMessage({ source: FROM_EXT, type }, window.location.origin)

window.addEventListener('message', async (event) => {
  if (event.source !== window || event.origin !== window.location.origin) return
  const msg = event.data
  if (!msg || msg.source !== FROM_PAGE) return

  if (msg.type === 'PING') return reply('READY')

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
