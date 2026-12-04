// Dashboard-only preferences. Extension switches live in the extension, not here.
const KEY = 'mailpulse-ui'
const DEFAULTS = { confirmSignOut: false, showSignalNote: true }

export function getUiPrefs() {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}')
    return {
      confirmSignOut: saved.confirmSignOut === true,
      showSignalNote: saved.showSignalNote !== false,
    }
  } catch {
    return { ...DEFAULTS }
  }
}

export function setUiPrefs(patch) {
  const next = { ...getUiPrefs(), ...patch }
  localStorage.setItem(KEY, JSON.stringify(next))
  window.dispatchEvent(new Event('mailpulse-ui'))
  return next
}
