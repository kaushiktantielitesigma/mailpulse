// Saves the Gmail message id of each tracked email, so the dashboard can open that exact message.
// Source: Gmail's own Sent list (no Gmail API). Each row (tr.zA) carries:
//   - subject:   .bog (text)
//   - To emails: span[email="..."] in the row
//   - sent time: a span[title="Fri, Dec 4, 2026, 4:06 PM"] (minute precision)
//   - message id: data-legacy-last-non-draft-message-id on the subject span
//
// A row is matched to a tracked email only when it is unambiguous:
//   same subject + recipient is in the To list + sent within 2 minutes of sentAt,
//   and that tracked email has exactly one such row AND that row has exactly one such tracked email.
// Otherwise nothing is saved (a wrong link is worse than no link).

import { normalizeSubject } from '../shared/format.js'

const HEX_ID = /^[0-9a-f]{10,32}$/i
const WINDOW_MS = 2 * 60_000
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const TITLE_RE = /^\w{3},\s*(\w{3})\s+(\d{1,2}),\s*(\d{4}),\s*(\d{1,2}):(\d{2})\s*(AM|PM)$/i

// Tracking ids already sent to the service worker in this page session (one save per email).
const requested = new Set()

function save(trackingId, base, messageId) {
  if (!trackingId || requested.has(trackingId)) return
  requested.add(trackingId)
  try {
    chrome.runtime.sendMessage({ type: 'SAVE_GMAIL_LINK', trackingId, base, messageId }, (res) => {
      if (chrome.runtime.lastError || !res?.ok) requested.delete(trackingId) // retry on the next pass
    })
  } catch {
    requested.delete(trackingId) // extension context gone
  }
}

/** Gmail's time title ("Fri, Dec 4, 2026, 4:06 PM") as a local timestamp (ms), or null. */
export function parseRowTime(title) {
  const m = TITLE_RE.exec((title || '').trim())
  if (!m) return null
  const month = MONTHS.indexOf(m[1].toLowerCase())
  if (month < 0) return null
  let hour = Number(m[4]) % 12
  if (m[6].toUpperCase() === 'PM') hour += 12
  return new Date(Number(m[3]), month, Number(m[2]), hour, Number(m[5])).getTime()
}

function readRow(row) {
  const subjectEl = row.querySelector('.bog')
  const subject = normalizeSubject(subjectEl?.textContent)
  const messageId = (
    row.querySelector('[data-legacy-last-non-draft-message-id]') || row.querySelector('[data-legacy-last-message-id]')
  )?.getAttribute('data-legacy-last-non-draft-message-id')
  const dateEl = [...row.querySelectorAll('span[title]')].find((s) => TITLE_RE.test(s.getAttribute('title') || ''))
  const sentAt = parseRowTime(dateEl?.getAttribute('title'))
  const emails = [...row.querySelectorAll('span[email]')].map((s) => (s.getAttribute('email') || '').toLowerCase()).filter(Boolean)
  if (!subject || !sentAt || !emails.length || !messageId || !HEX_ID.test(messageId)) return null
  return { subject, sentAt, emails, messageId: messageId.toLowerCase() }
}

const recipientsOf = (t) => (t.recipient || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)

/** Rows that can belong to this tracked email (same subject, a To address matches, close in time). */
function rowsFor(t, rows) {
  const subject = normalizeSubject(t.subject)
  const to = recipientsOf(t)
  const sentAt = new Date(t.sentAt).getTime()
  return rows.filter((r) => r.subject === subject && r.emails.some((e) => to.includes(e)) && Math.abs(r.sentAt - sentAt) <= WINDOW_MS)
}

/** Tracked emails that can belong to this row. */
function trackedFor(row, tracked) {
  return tracked.filter((t) => {
    const sentAt = new Date(t.sentAt).getTime()
    return normalizeSubject(t.subject) === row.subject && recipientsOf(t).some((e) => row.emails.includes(e)) && Math.abs(row.sentAt - sentAt) <= WINDOW_MS
  })
}

/**
 * Matches the Sent list rows to tracked emails and saves each unambiguous match.
 * `tracked` is the overview's `recent` list (newest first). Safe to call often: each email is saved once.
 */
export function syncGmailLinks(tracked) {
  const account = /\/mail\/u\/(\d{1,2})\//.exec(location.pathname)
  if (!account || !tracked?.length) return
  const base = `https://mail.google.com/mail/u/${account[1]}/`

  // Candidates are counted over ALL tracked emails (saved ones too), so a row is never matched
  // to an email just because its real twin was already saved.
  const rows = [...document.querySelectorAll('tr.zA')].map(readRow).filter(Boolean)
  for (const row of rows) {
    const candidates = trackedFor(row, tracked)
    if (candidates.length !== 1) continue // none, or several: ambiguous
    const [t] = candidates
    if (t.gmailLink || !t.id) continue // already saved
    if (rowsFor(t, rows).length !== 1) continue // the tracked email matches more than one row
    save(t.id, base, row.messageId)
  }
}
