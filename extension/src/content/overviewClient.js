// One shared poller for everything that lives inside Gmail (sent-list marks + floating widget).
// It asks the service worker for data (content scripts cannot call our API because of CORS).

let state = { loaded: false, data: null, error: null, code: null }
const subscribers = new Set()
let timer = null
let inFlight = false

function publish(next) {
  state = next
  subscribers.forEach((cb) => cb(state))
}

function ask(message) {
  return new Promise((resolve) => {
    try {
      chrome.runtime.sendMessage(message, (res) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: 'Extension was reloaded. Refresh Gmail.', code: 'RELOADED' })
        } else {
          resolve(res || { ok: false, error: 'No response' })
        }
      })
    } catch {
      resolve({ ok: false, error: 'Extension was reloaded. Refresh Gmail.', code: 'RELOADED' })
    }
  })
}

export async function refresh(force = false) {
  if (inFlight) return
  inFlight = true
  try {
    const res = await ask({ type: 'GET_OVERVIEW', force })
    if (res.ok) {
      publish({ loaded: true, data: res.data, error: null, code: null })
    } else {
      publish({
        loaded: true,
        // keep the last good data on transient network errors, drop it when signed out
        data: res.code === 'NOT_SIGNED_IN' ? null : state.data,
        error: res.error,
        code: res.code,
      })
    }
  } finally {
    inFlight = false
  }
}

export const markSeen = () => ask({ type: 'MARK_SEEN' })
export const getState = () => state

export function subscribe(cb) {
  subscribers.add(cb)
  cb(state)
  return () => subscribers.delete(cb)
}

export function startPolling() {
  if (timer) return
  refresh()
  // Every 5s while Gmail is visible: ask the service worker for new opens (notifications come fast).
  // Every 15s: refresh the overview (marks, widget stats).
  let tick = 0
  timer = setInterval(() => {
    if (document.visibilityState !== 'visible') return
    ask({ type: 'CHECK_OPENS' })
    if (++tick % 3 === 0) refresh()
  }, 5_000)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh())
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.auth) refresh(true) // signed in / out
    })
    // The service worker saw a new open: redraw the marks now instead of waiting for the next poll.
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.type === 'OVERVIEW_CHANGED') refresh(true)
    })
  } catch {
    /* extension context gone */
  }
}
