import { DASHBOARD_URL, createTracking, getOverview, markSenderView, saveGmailLink, sendGroup } from '../shared/api.js'
import { getPrefs } from '../shared/notifPrefs.js'

const POLL_ALARM = 'mailpulse-poll'
const ICON = 'mailpulse-logo-128.png'
const HOUR = 3_600_000

// ---------- overview cache (shared by the Gmail widget, sent-list marks and popup) ----------
let cache = { at: 0, data: null }

async function fetchOverview({ force = false } = {}) {
  if (!force && cache.data && Date.now() - cache.at < 8_000) return cache.data
  const data = await getOverview()
  cache = { at: Date.now(), data }
  return data
}

// ---------- notifications + badge ----------
const parts = (item) => (item.recipient || '').split(',').map((s) => s.trim()).filter(Boolean)

function who(item) {
  // Group emails: one record per recipient, so the name is exact ("Yash opened your email").
  if (item.groupId) return item.recipientName || parts(item)[0] || 'A recipient'
  const list = parts(item)
  // Shared CC/To pixel cannot tell which address opened — stay honest.
  return list.length > 1 ? `someone among ${list[0]} +${list.length - 1}` : list[0] || 'A recipient'
}

const subjectOf = (item) => `“${item.subject || '(no subject)'}”`

const TEXT = {
  first: (i) => ({
    title: i.groupId ? `${who(i)} opened your email` : 'Open detected',
    message: i.groupId ? `${subjectOf(i)}${i.recipientType && i.recipientType !== 'TO' ? ` (${i.recipientType})` : ''}` : `${who(i)} may have opened ${subjectOf(i)}`,
  }),
  multiple: (i) => ({ title: 'Opened multiple times', message: `${who(i)}: ${subjectOf(i)} has ${i.openCount} open signals` }),
  reopened: (i) => ({ title: 'Opened again', message: `${who(i)} may have reopened ${subjectOf(i)} after a long time` }),
  click: (i) => ({
    title: 'Link clicked',
    message: `${who(i)} may have clicked a link in ${subjectOf(i)}`,
  }),
  notOpened: (i, hours) => ({ title: 'Not opened yet', message: `${subjectOf(i)} to ${parts(i)[0] || 'recipient'} has no open detected after ${hours}h` }),
}

/** Works out which notifications are due, according to the user's preferences. */
function detectEvents(items, state, prefs, baseline) {
  const events = []
  const now = Date.now()
  if (!state.firstNotified) state.firstNotified = {}
  if (!state.clickNotified) state.clickNotified = {}

  for (const item of items) {
    const prev = state.emails[item.id]

    if (baseline) {
      // Remember existing opens/clicks so the next poll does not treat them as brand-new.
      if (item.openCount > 0) state.firstNotified[item.id] = true
      if ((item.clickCount ?? 0) > 0) state.clickNotified[item.id] = true
    } else {
      // Link clicks: notify only on the FIRST click of an email.
      const knownClicks = prev ? prev.clicks ?? item.clickCount ?? 0 : 0
      if (
        prefs.linkClicks &&
        (item.clickCount ?? 0) > 0 &&
        knownClicks === 0 &&
        !state.clickNotified[item.id]
      ) {
        events.push({ kind: 'click', item })
        state.clickNotified[item.id] = true
      }

      // First open only (once per email). Re-opens never notify unless prefs reopened/multipleOpens.
      if (prefs.firstOpen && item.openCount > 0 && !state.firstNotified[item.id]) {
        const crossedToOpen = !prev || (prev.count === 0 && item.openCount > prev.count)
        if (crossedToOpen || (!prev && item.openCount > 0)) {
          events.push({ kind: 'first', item })
          state.firstNotified[item.id] = true
        }
      } else if (prev && item.openCount > prev.count && prev.count > 0) {
        const gap = new Date(item.lastOpenedAt) - new Date(prev.lastOpenedAt)
        if (prefs.reopened && gap > 24 * HOUR) events.push({ kind: 'reopened', item })
        else if (prefs.multipleOpens && item.openCount >= 3 && prev.count < 3) events.push({ kind: 'multiple', item })
      }

      // "Not opened after N hours": only inside the 24h window after the threshold.
      const age = now - new Date(item.sentAt).getTime()
      const limit = prefs.notOpenedHours * HOUR
      if (prefs.notOpened && item.openCount === 0 && age > limit && age < limit + 24 * HOUR && !state.notOpened[item.id]) {
        events.push({ kind: 'notOpened', item })
        state.notOpened[item.id] = true
      }
    }
    state.emails[item.id] = { count: item.openCount, lastOpenedAt: item.lastOpenedAt, clicks: item.clickCount ?? 0 }
  }
  return events
}

/** True when a Gmail tab is the active tab of the focused window AND the in-Gmail widget is shown. */
async function userIsLookingAtGmailWithWidget() {
  // lastFocusedWindow alone is not enough: if the user is in another app (ChatGPT, etc.) Chrome still
  // reports its last window. `focused` is true only while Chrome itself has OS focus.
  const win = await chrome.windows.getLastFocused({ populate: true })
  if (!win?.focused) return false
  const tab = win.tabs?.find((t) => t.active)
  if (!tab?.url?.startsWith('https://mail.google.com/')) return false
  const { showWidget } = await chrome.storage.local.get('showWidget')
  return showWidget !== false
}

async function notifyGmailTabs() {
  const tabs = await chrome.tabs.query({ url: 'https://mail.google.com/*' })
  for (const t of tabs) {
    // Tabs without our content script (e.g. just opened) reject; that's fine.
    chrome.tabs.sendMessage(t.id, { type: 'OVERVIEW_CHANGED' }).catch(() => {})
  }
}

async function checkForNewOpens() {
  let data
  try {
    data = await fetchOverview({ force: true })
  } catch (err) {
    console.warn('[MailPulse] open check failed:', err?.message)
    chrome.action.setBadgeText({ text: '' })
    return
  }

  const { notifState, seenAt } = await chrome.storage.local.get(['notifState', 'seenAt'])
  const baseline = !notifState // first run: remember what exists, don't notify for old opens
  const state = notifState || { emails: {}, notOpened: {} }
  const prefs = await getPrefs()

  const unique = new Map()
  for (const item of [...data.recent, ...data.activity, ...(data.clicks || [])]) unique.set(item.id, item)
  const before = Object.fromEntries(Object.entries(state.emails).map(([id, v]) => [id, `${v.count}:${v.clicks ?? 0}`]))
  const events = detectEvents([...unique.values()], state, prefs, baseline)
  await chrome.storage.local.set({ notifState: state })

  // Any open/click-count change: tell the open Gmail tabs to redraw their marks now (no 15s wait).
  if ([...unique.values()].some((i) => before[i.id] !== `${i.openCount}:${i.clickCount ?? 0}`)) notifyGmailTabs()

  // First-open Chrome notify always fires (even with Gmail focused) so it cannot be lost if the
  // in-Gmail toast misses a race. Other kinds still skip when the user is already watching Gmail.
  const seeingItInGmail = await userIsLookingAtGmailWithWidget()
  if (events.length) {
    // Group emails can produce several first opens at once (one per recipient): show them all, in open order.
    events.sort((a, b) => new Date(a.item.firstOpenedAt || 0) - new Date(b.item.firstOpenedAt || 0))
    for (const { kind, item } of events.slice(0, 6)) {
      if (seeingItInGmail && kind !== 'notOpened' && kind !== 'first') continue
      const text = TEXT[kind](item, prefs.notOpenedHours)
      // Stable ids: first/click notify once per email (re-open must not create a new popup).
      const id =
        kind === 'click' ? `click-${item.id}` : kind === 'first' ? `first-${item.id}` : `${kind}-${item.id}-${item.openCount}`
      const openedAt =
        kind === 'click'
          ? item.lastClickedAt || item.firstClickedAt
          : kind === 'first'
            ? item.firstOpenedAt || item.lastOpenedAt
            : item.lastOpenedAt
      const notifAt = new Date()
      console.log('[MailPulse notif]', {
        kind,
        subject: item.subject,
        recipient: item.recipient,
        receiverOpenedAt: openedAt ? new Date(openedAt).toLocaleTimeString() : '—',
        chromeNotifAt: notifAt.toLocaleTimeString(),
        delaySec: openedAt ? `${((notifAt.getTime() - new Date(openedAt).getTime()) / 1000).toFixed(1)}s` : '—',
      })
      chrome.notifications.create(id, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL(ICON),
        requireInteraction: true, // stays on screen until the user closes it
        priority: 2,
        ...text,
      })
    }
  }

  // Badge = opens since you last looked at the widget / popup.
  const since = seenAt ? new Date(seenAt).getTime() : 0
  const unseen = data.activity.filter((a) => a.lastOpenedAt && new Date(a.lastOpenedAt).getTime() > since).length
  chrome.action.setBadgeBackgroundColor({ color: '#1a56db' })
  chrome.action.setBadgeText({ text: unseen ? String(unseen) : '' })
}

function ensureAlarm() {
  chrome.alarms.get(POLL_ALARM, (a) => {
    if (!a) chrome.alarms.create(POLL_ALARM, { periodInMinutes: 0.5 })
  })
}

chrome.runtime.onInstalled.addListener((details) => {
  ensureAlarm()
  checkForNewOpens()
  // First install: start the onboarding flow (Connect Gmail -> Pricing -> Gmail).
  if (details.reason === 'install') {
    chrome.tabs.create({ url: `${DASHBOARD_URL}/getting-started?source=extension` })
  }
})
chrome.runtime.onStartup.addListener(() => {
  ensureAlarm()
  checkForNewOpens()
})
chrome.alarms.onAlarm.addListener((a) => a.name === POLL_ALARM && checkForNewOpens())
ensureAlarm()

chrome.notifications.onClicked.addListener(() => {
  chrome.tabs.create({ url: 'https://mail.google.com/' })
})

// ---------- messages from content scripts / popup ----------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  // The content script runs on mail.google.com where CORS blocks our API; the service worker has
  // host permission for the API origin, so it makes the requests.
  if (msg?.type === 'CREATE_TRACKING') {
    createTracking({ recipient: msg.recipient, subject: msg.subject, links: msg.links, groupFallback: msg.groupFallback })
      .then((data) => {
        cache = { at: 0, data: null } // new email -> refresh marks quickly
        sendResponse({ ok: true, trackingId: data.trackingId, pixelUrl: data.pixelUrl, linkUrls: data.linkUrls || [] })
      })
      .catch((err) => sendResponse({ ok: false, code: err.code, error: err.message }))
    return true
  }

  if (msg?.type === 'SEND_GROUP') {
    sendGroup(msg.payload)
      .then((data) => {
        cache = { at: 0, data: null } // new records -> refresh marks quickly
        sendResponse({ ok: true, data })
      })
      .catch((err) => sendResponse({ ok: false, code: err.code, status: err.status, error: err.message, failed: err.data?.failed }))
    return true
  }

  if (msg?.type === 'SAVE_GMAIL_LINK') {
    saveGmailLink(msg.trackingId, { base: msg.base, messageId: msg.messageId })
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, code: err.code, error: err.message }))
    return true
  }

  if (msg?.type === 'SENDER_VIEW') {
    markSenderView(msg.trackingId, { closing: !!msg.closing })
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, code: err.code, error: err.message }))
    return true
  }

  if (msg?.type === 'GET_OVERVIEW') {
    fetchOverview({ force: !!msg.force })
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, code: err.code, error: err.message }))
    return true
  }

  // Gmail tab asks for an immediate check (fast path while Gmail is open; the alarm is the backup).
  if (msg?.type === 'CHECK_OPENS') {
    checkForNewOpens()
      .catch(() => {})
      .finally(() => sendResponse({ ok: true }))
    return true
  }

  if (msg?.type === 'MARK_SEEN') {
    chrome.storage.local.set({ seenAt: Date.now() }).then(() => {
      chrome.action.setBadgeText({ text: '' })
      sendResponse({ ok: true })
    })
    return true
  }
})

// Signing in/out (dashboard bridge or popup) invalidates the cache and refreshes right away.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && changes.auth) {
    cache = { at: 0, data: null }
    checkForNewOpens()
  }
})
