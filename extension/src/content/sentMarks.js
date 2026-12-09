// Adds ✓ (tracked) / ✓✓ (open detected) marks to message rows in the Gmail list.
// Gmail rows don't expose our tracking id, so rows are matched to tracked emails by subject
// (the most recent tracked email with that subject wins).

import { subscribe } from './overviewClient.js'
import { normalizeSubject, timeAgo } from '../shared/format.js'
import { CHECK, CHECK_SHIFT } from '../shared/mark.js'
import { syncGmailLinks } from './gmailLink.js'

const MARK = 'mailpulse-mark'
const LOOK = 'line5' // bump when the mark's look changes, so old marks redraw
const SILVER = '#c4c5c5'
const OPENED = '#3b82f6'

function markIcon(opened) {
  const color = opened ? OPENED : SILVER
  const stroke = `fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"`
  const box = opened ? '0 0 21 11' : '0 0 13.6 11'
  const size = opened ? 'width:20px;height:11px' : 'width:13px;height:11px'
  const second = opened ? `<path d="${CHECK}" transform="translate(${CHECK_SHIFT} 0)" ${stroke}/>` : ''
  return `<svg viewBox="${box}" aria-hidden="true" style="display:block;${size}"><path d="${CHECK}" ${stroke}/>${second}</svg>`
}

let index = new Map() // subject -> tracked emails with that subject, newest first
let groups = new Map() // groupId -> every recipient record of that group email
let latestRecent = []

function rebuildIndex(data) {
  latestRecent = data?.recent || []
  index = new Map()
  groups = new Map()
  for (const email of data?.recent || []) {
    const key = normalizeSubject(email.subject)
    if (key) index.set(key, [...(index.get(key) || []), email]) // recent[] is newest first
    if (email.groupId) groups.set(email.groupId, [...(groups.get(email.groupId) || []), email])
  }
}

/**
 * The tracked email shown on a row. Group emails are sent as one copy per recipient, so the Sent list has one
 * row per recipient: prefer the record whose recipient is on the row, else the newest with that subject.
 */
function emailForRow(row, subjectEl) {
  const list = subjectEl && index.get(normalizeSubject(subjectEl.textContent))
  if (!list?.length) return null
  const onRow = new Set([...row.querySelectorAll('span[email]')].map((s) => (s.getAttribute('email') || '').toLowerCase()))
  return list.find((e) => e.groupId && onRow.has((e.recipient || '').toLowerCase())) || list[0]
}

const nameOf = (e) => e.recipientName || e.recipient

/** "2 of 3 opened: Yash, Priya" for a group email. */
function groupLine(email) {
  const members = groups.get(email.groupId) || [email]
  const opened = members
    .filter((m) => m.openCount > 0)
    .sort((a, b) => new Date(a.firstOpenedAt) - new Date(b.firstOpenedAt))
  return `group email · ${opened.length} of ${members.length} opened${opened.length ? `: ${opened.map(nameOf).join(', ')}` : ''}`
}

const clicksText = (email) => (email.clickCount > 0 ? `${email.clickCount} click${email.clickCount > 1 ? 's' : ''}` : '')

function describe(email) {
  const clicks = clicksText(email) ? ` · ${clicksText(email)}` : ''
  if (email.groupId) {
    const own = email.openCount > 0 ? `${nameOf(email)} opened (${email.openCount}×, last ${timeAgo(email.lastOpenedAt)})` : `${nameOf(email)}: no open yet`
    return `MailPulse: ${own}${clicks} · ${groupLine(email)}`
  }
  if (email.openCount > 0) {
    const times = email.openCount > 1 ? `${email.openCount} opens` : '1 open'
    return `MailPulse: open detected · ${times}${clicks} · last ${timeAgo(email.lastOpenedAt)} (approximate)`
  }
  if (email.clickCount > 0) return `MailPulse: link clicked${clicks} (approximate)`
  return 'MailPulse: tracked · no open detected yet'
}

function decorateRows() {
  if (!showMarks) {
    clearMarks()
    return
  }
  document.querySelectorAll('tr.zA').forEach((row) => {
    const subjectEl = row.querySelector('.bog')
    const existing = row.querySelector(`.${MARK}`)
    const email = emailForRow(row, subjectEl)

    if (!email) {
      existing?.remove()
      return
    }
    // A click also means the email was read (even if the image was blocked), so it earns the blue ✓✓.
    // Group email shown as one Sent row: ✓✓ as soon as ANY recipient opened it.
    const members = email.groupId ? groups.get(email.groupId) || [email] : [email]
    const opened = members.some((m) => m.openCount > 0 || m.clickCount > 0)
    const stamp = `${LOOK}:${email.id}:${opened ? 2 : 1}:${email.openCount}:${email.lastOpenedAt}:${email.clickCount ?? 0}:${email.groupId ? groupLine(email) : ''}`
    if (existing && existing.dataset.stamp === stamp) return

    const el = existing || document.createElement('span')
    el.className = MARK
    el.dataset.stamp = stamp
    el.title = describe(email)
    el.style.cssText = 'display:inline-flex;align-items:center;margin-right:6px;vertical-align:-3px;line-height:0;flex:none;background:none;border:0;padding:0;'
    const clicks = clicksText(email)
    el.innerHTML = markIcon(opened) + (clicks ? `<span style="margin-left:4px;font:500 10px/1 system-ui,sans-serif;color:#1a56db;line-height:1;white-space:nowrap">· ${clicks}</span>` : '')
    if (!existing) subjectEl.before(el)
  })
}

let showMarks = true
let rafPending = false
let linksScheduled = false

// Re-draw marks on the very next animation frame so Gmail replacing a row after Send never blinks.
function schedule() {
  if (!rafPending) {
    rafPending = true
    requestAnimationFrame(() => {
      rafPending = false
      decorateRows()
    })
  }
  if (!linksScheduled) {
    linksScheduled = true
    setTimeout(() => {
      linksScheduled = false
      syncGmailLinks(latestRecent)
    }, 250)
  }
}

function clearMarks() {
  document.querySelectorAll(`.${MARK}`).forEach((el) => el.remove())
}

export function installSentMarks() {
  subscribe((state) => {
    rebuildIndex(state.data)
    decorateRows()
    syncGmailLinks(latestRecent)
  })
  try {
    chrome.storage.local.get('showSentMarks', (d) => {
      showMarks = d.showSentMarks !== false
      if (!showMarks) clearMarks()
    })
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.showSentMarks) return
      showMarks = changes.showSentMarks.newValue !== false
      if (showMarks) decorateRows()
      else clearMarks()
    })
  } catch {
    /* extension context gone */
  }
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true })
}
