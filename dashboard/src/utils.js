export const fmtDateTime = (d) =>
  d ? new Date(d).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'

export function timeAgo(value) {
  if (!value) return '—'
  const s = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000))
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`
  return new Date(value).toLocaleDateString()
}

export const firstRecipient = (r) => (r || '').split(',')[0].trim()

// Gmail has no link to a single sent message from here (we don't store Message-ID), so search for it:
// Sent folder + first recipient + exact subject, limited to the day it was sent (local time).
const gmailDay = (d) => {
  const x = new Date(d)
  const pad = (n) => String(n).padStart(2, '0')
  return `${x.getFullYear()}/${pad(x.getMonth() + 1)}/${pad(x.getDate())}`
}
export function gmailSearchUrl({ recipient, subject, sentAt }) {
  const to = firstRecipient(recipient)
  const parts = ['in:sent']
  if (to) parts.push(`to:${to}`)
  if (subject) parts.push(`subject:"${subject.replace(/"/g, '')}"`)
  if (sentAt) {
    const day = new Date(sentAt)
    const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1)
    parts.push(`after:${gmailDay(day)}`, `before:${gmailDay(next)}`)
  }
  return `https://mail.google.com/mail/u/0/#search/${encodeURIComponent(parts.join(' '))}`
}

/** Exact Gmail message when the extension saved its thread link; otherwise a search for it. */
export function gmailOpenUrl(t) {
  return t.gmailLink || gmailSearchUrl(t)
}

/** A pixel can't tell WHICH of several recipients opened an email, so don't claim it. */
/** Group emails are tracked per recipient (one record each), so `name` is that one person. */
export function recipientInfo(recipient, name = '') {
  const list = (recipient || '').split(',').map((s) => s.trim()).filter(Boolean)
  return { first: name || list[0] || '', others: Math.max(0, list.length - 1), multiple: list.length > 1 }
}
export const initialOf = (s) => (s || '').replace(/[^a-z0-9]/gi, '').charAt(0).toUpperCase() || '?'

const COLORS = ['#0f766e', '#2563eb', '#7c3aed', '#db2777', '#d97706', '#475569', '#16a34a']
export const colorFor = (s) => {
  let h = 0
  for (const c of s || '') h = (h * 31 + c.charCodeAt(0)) >>> 0
  return COLORS[h % COLORS.length]
}

const csvCell = (v) => {
  let s = v == null ? '' : String(v)
  // neutralise spreadsheet formula injection (=, +, -, @ at the start of a cell)
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return `"${s.replace(/"/g, '""')}"`
}

/** Builds a CSV file in the browser and downloads it. rows = array of arrays. */
export function downloadCsv(filename, rows) {
  const text = '\ufeff' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n')
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }))
  const a = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }
export function dayLabel(value) {
  const d = startOfDay(value)
  const diff = Math.round((startOfDay(Date.now()) - d) / 86400000)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  return d.toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric' })
}
export const fmtTime = (d) => new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

/** "2h 5m", "3d" � for how long an email took to get its first open. */
export function fmtDuration(ms) {
  const m = Math.round(ms / 60000)
  if (m < 1) return '<1m'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60)
  if (h < 48) return `${h}h ${m % 60}m`
  return `${Math.round(h / 24)}d`
}
