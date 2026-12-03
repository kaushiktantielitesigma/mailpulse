// Adds ✓ (tracked) / ✓✓ (open detected) marks to message rows in the Gmail list.
// Gmail rows don't expose our tracking id, so rows are matched to tracked emails by subject
// (the most recent tracked email with that subject wins).

import { subscribe } from './overviewClient.js'
import { normalizeSubject, timeAgo } from '../shared/format.js'
import { CHECK, CHECK_SHIFT } from '../shared/mark.js'

const MARK = 'mailpulse-mark'
const LOOK = 'line4' // bump when the mark's look changes, so old marks redraw
const SILVER = '#c4c5c5'
const GREEN = '#4ecf7c'

function markIcon(opened) {
  const color = opened ? GREEN : SILVER
  const stroke = `fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"`
  const box = opened ? '0 0 21 11' : '0 0 13.6 11'
  const size = opened ? 'width:20px;height:11px' : 'width:13px;height:11px'
  const second = opened ? `<path d="${CHECK}" transform="translate(${CHECK_SHIFT} 0)" ${stroke}/>` : ''
  return `<svg viewBox="${box}" aria-hidden="true" style="display:block;${size}"><path d="${CHECK}" ${stroke}/>${second}</svg>`
}

let index = new Map()

function rebuildIndex(data) {
  index = new Map()
  for (const email of data?.recent || []) {
    const key = normalizeSubject(email.subject)
    if (key && !index.has(key)) index.set(key, email) // recent[] is newest first
  }
}

function describe(email) {
  if (email.openCount > 0) {
    const times = email.openCount > 1 ? `${email.openCount} opens` : '1 open'
    return `MailPulse: open detected · ${times} · last ${timeAgo(email.lastOpenedAt)} (approximate)`
  }
  return 'MailPulse: tracked · no open detected yet'
}

function decorateRows() {
  document.querySelectorAll('tr.zA').forEach((row) => {
    const subjectEl = row.querySelector('.bog')
    const existing = row.querySelector(`.${MARK}`)
    const email = subjectEl && index.get(normalizeSubject(subjectEl.textContent))

    if (!email) {
      existing?.remove()
      return
    }
    const opened = email.openCount > 0
    const stamp = `${LOOK}:${opened ? 2 : 1}:${email.openCount}:${email.lastOpenedAt}`
    if (existing && existing.dataset.stamp === stamp) return

    const el = existing || document.createElement('span')
    el.className = MARK
    el.dataset.stamp = stamp
    el.title = describe(email)
    el.style.cssText = 'display:inline-flex;align-items:center;margin-right:6px;vertical-align:-3px;line-height:0;flex:none;background:none;border:0;padding:0;'
    el.innerHTML = markIcon(opened)
    if (!existing) subjectEl.before(el)
  })
}

let scheduled = false
function schedule() {
  if (scheduled) return
  scheduled = true
  setTimeout(() => {
    scheduled = false
    decorateRows()
  }, 250)
}

export function installSentMarks() {
  subscribe((state) => {
    rebuildIndex(state.data)
    decorateRows()
  })
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true })
}
