// Tells the server when the sender is reading one of their OWN sent emails in Gmail.
// Gmail loads the tracking image for the sender too; those loads are not the recipient opening the email.
// While the sender reads it, the server ignores pixel hits (no count, no alert). Nothing is deleted.
//
// Detection works in any thread view (#sent/<id>, #inbox/<id> from "Open in Gmail", #all/<id>, #search/.../<id>):
//  1. If the hash ends with the saved message id of a tracked email, match directly.
//  2. Otherwise match the open message's subject + send time (within 2 min) + To address to exactly one tracked email.

import { subscribe } from './overviewClient.js'
import { normalizeSubject } from '../shared/format.js'
import { parseRowTime } from './gmailLink.js'

const TICK_MS = 2_000 // short, so the window opens before Gmail's image load finishes
const HEARTBEAT_MS = 60_000
const MATCH_WINDOW_MS = 2 * 60_000
const THREAD_HASH = /^#[^/]+\/.+/
const HASH_HEX_ID = /\/([0-9a-f]{10,32})$/i

let recent = [] // overview list, newest first
let active = null // { id } while a tracked sent email is open
let lastBeat = 0
let timer = null

/** Direct match when the URL hash ends with the saved Gmail message id (e.g. from "Open in Gmail"). */
function trackedIdFromHash() {
  const m = HASH_HEX_ID.exec(location.hash)
  if (!m) return null
  const suffix = `/${m[1].toLowerCase()}`
  const hits = recent.filter((t) => t.id && t.gmailLink && t.gmailLink.toLowerCase().endsWith(suffix))
  return hits.length === 1 ? hits[0].id : null
}

/** The open message in Gmail, or null. Cheap when the URL is a list view (#inbox, #sent, ...). */
function openThread() {
  if (!THREAD_HASH.test(location.hash)) return null
  const subject = normalizeSubject(document.querySelector('h2.hP')?.textContent)
  if (!subject) return null
  const timeEl = [...document.querySelectorAll('span[title]')].find((s) => parseRowTime(s.getAttribute('title')))
  const sentAt = parseRowTime(timeEl?.getAttribute('title'))
  if (!sentAt) return null
  const emails = [...document.querySelectorAll('span[email]')].map((s) => (s.getAttribute('email') || '').toLowerCase()).filter(Boolean)
  return { subject, sentAt, emails }
}

/** Exactly one tracked email may match; otherwise we do not claim the view. */
function trackedIdFor(thread) {
  const hits = recent.filter((t) => {
    if (!t.id || normalizeSubject(t.subject) !== thread.subject) return false
    if (Math.abs(new Date(t.sentAt).getTime() - thread.sentAt) > MATCH_WINDOW_MS) return false
    const to = (t.recipient || '').split(',').map((s) => s.trim().toLowerCase())
    return !thread.emails.length || thread.emails.some((e) => to.includes(e))
  })
  return hits.length === 1 ? hits[0].id : null
}

function send(trackingId, closing) {
  try {
    chrome.runtime.sendMessage({ type: 'SENDER_VIEW', trackingId, closing }, () => void chrome.runtime.lastError)
  } catch {
    /* extension context gone */
  }
}

function leave() {
  if (!active) return
  send(active.id, true)
  active = null
  lastBeat = 0
}

function tick() {
  if (!THREAD_HASH.test(location.hash)) {
    if (active) leave()
    return
  }
  const id = trackedIdFromHash() || (() => {
    const thread = openThread()
    return thread ? trackedIdFor(thread) : null
  })()
  if (active && active.id !== id) leave()
  if (!id) return
  const now = Date.now()
  if (!active) active = { id }
  if (now - lastBeat >= HEARTBEAT_MS || lastBeat === 0) {
    lastBeat = now
    send(id, false)
  }
}

export function watchSenderView() {
  if (timer) return
  subscribe((state) => {
    if (state.data?.recent) {
      recent = state.data.recent
      tick()
    }
  })
  timer = setInterval(tick, TICK_MS)
  window.addEventListener('hashchange', tick)
  window.addEventListener('pagehide', leave)
}
