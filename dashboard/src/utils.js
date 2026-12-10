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

const TYPE_ORDER = { TO: 0, CC: 1, BCC: 2 }

/** Display name for a tracking / feed recipient row. */
export const displayName = (r) => r?.recipientName || r?.recipient || ''

/** Primary name + "+N" for multi-recipient emails (list/feed rows). */
export function plusOthers(primary, total) {
  const name = (typeof primary === 'string' ? primary : displayName(primary)) || 'Someone'
  const n = Math.max(0, (total || 0) - 1)
  return { name, others: n, label: n > 0 ? `${name} +${n}` : name }
}

export const emailDetailPath = (id, from = '') => {
  const q = from ? `?from=${encodeURIComponent(from)}` : ''
  return `/emails/${id}${q}`
}

/** Sort To → CC → BCC, then by name. */
export function sortRecipients(list = []) {
  return [...list].sort((a, b) => {
    const d = (TYPE_ORDER[a.recipientType] ?? 9) - (TYPE_ORDER[b.recipientType] ?? 9)
    return d || displayName(a).localeCompare(displayName(b))
  })
}

/**
 * Collapse per-recipient "sent" feed rows that share a groupId into one activity item
 * (opens/clicks stay per person).
 */
export function collapseGroupSent(items = []) {
  const out = []
  const indexByGroup = new Map()
  for (const it of items) {
    if (it.kind !== 'sent' || !it.groupId) {
      out.push(it)
      continue
    }
    const at = indexByGroup.get(it.groupId)
    const person = {
      trackingId: it.trackingId,
      recipient: it.recipient,
      recipientName: it.recipientName || '',
      recipientType: it.recipientType || 'TO',
    }
    // The feed API already groups a compose into one row with every recipient; keep that list.
    const people = it.recipients?.length ? it.recipients : [person]
    if (at == null) {
      indexByGroup.set(it.groupId, out.length)
      out.push({ ...it, recipients: [...people] })
      continue
    }
    const row = out[at]
    for (const p of people) {
      if (!row.recipients.some((r) => r.trackingId === p.trackingId)) row.recipients.push(p)
    }
    // Prefer a TO recipient as the row's primary tracking id / avatar.
    if ((person.recipientType || 'TO') === 'TO' && (row.recipientType || 'TO') !== 'TO') {
      Object.assign(row, {
        trackingId: it.trackingId,
        recipient: it.recipient,
        recipientName: it.recipientName || '',
        recipientType: person.recipientType,
      })
    }
  }
  for (const row of out) {
    if (row.recipients) row.recipients = sortRecipients(row.recipients)
  }
  return out
}

/** Collapse Email Tracking table rows that share a groupId into one email row. */
export function collapseGroupEmails(items = []) {
  const out = []
  const indexByGroup = new Map()
  for (const t of items) {
    if (!t.groupId) {
      out.push(t)
      continue
    }
    const at = indexByGroup.get(t.groupId)
    const person = {
      id: t.id,
      recipient: t.recipient,
      recipientName: t.recipientName || '',
      recipientType: t.recipientType || 'TO',
      status: t.status,
      openCount: t.openCount || 0,
      clickCount: t.clickCount || 0,
      firstOpenedAt: t.firstOpenedAt,
      lastOpenedAt: t.lastOpenedAt,
      lastClickedAt: t.lastClickedAt,
      gmailLink: t.gmailLink,
    }
    if (at == null) {
      indexByGroup.set(t.groupId, out.length)
      out.push({
        ...t,
        recipients: [person],
        openCount: t.openCount || 0,
        clickCount: t.clickCount || 0,
      })
      continue
    }
    const row = out[at]
    if (!row.recipients.some((r) => r.id === person.id)) row.recipients.push(person)
    row.openCount = (row.openCount || 0) + (t.openCount || 0)
    row.clickCount = (row.clickCount || 0) + (t.clickCount || 0)
    if (t.status === 'opened' || (t.openCount || 0) > 0) row.status = 'opened'
    if (t.firstOpenedAt && (!row.firstOpenedAt || new Date(t.firstOpenedAt) < new Date(row.firstOpenedAt))) {
      row.firstOpenedAt = t.firstOpenedAt
    }
    if (t.lastOpenedAt && (!row.lastOpenedAt || new Date(t.lastOpenedAt) > new Date(row.lastOpenedAt))) {
      row.lastOpenedAt = t.lastOpenedAt
    }
    if (t.lastClickedAt && (!row.lastClickedAt || new Date(t.lastClickedAt) > new Date(row.lastClickedAt))) {
      row.lastClickedAt = t.lastClickedAt
    }
    if ((person.recipientType || 'TO') === 'TO' && (row.recipientType || 'TO') !== 'TO') {
      Object.assign(row, {
        id: t.id,
        recipient: t.recipient,
        recipientName: t.recipientName || '',
        recipientType: person.recipientType,
        gmailLink: t.gmailLink || row.gmailLink,
      })
    }
  }
  for (const row of out) {
    if (row.recipients) row.recipients = sortRecipients(row.recipients)
  }
  return out
}

/** Merge a full /groups/:id payload into a collapsed email row (fills missing To/CC). */
export function mergeGroupIntoRow(row, groupPayload) {
  if (!row?.groupId || !groupPayload?.recipients?.length) return row
  const recipients = sortRecipients(groupPayload.recipients.map((r) => ({
    id: r.id,
    recipient: r.recipient,
    recipientName: r.recipientName || '',
    recipientType: r.recipientType || 'TO',
    status: r.status,
    openCount: r.openCount || 0,
    clickCount: r.clickCount || 0,
    firstOpenedAt: r.firstOpenedAt,
    lastOpenedAt: r.lastOpenedAt,
    lastClickedAt: r.lastClickedAt,
    gmailLink: r.gmailLink,
  })))
  const primary = recipients.find((r) => (r.recipientType || 'TO') === 'TO') || recipients[0]
  const firstOpenedAt = recipients.map((r) => r.firstOpenedAt).filter(Boolean).sort((a, b) => new Date(a) - new Date(b))[0] || null
  const lastOpenedAt = recipients.map((r) => r.lastOpenedAt).filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0] || null
  const lastClickedAt = recipients.map((r) => r.lastClickedAt).filter(Boolean).sort((a, b) => new Date(b) - new Date(a))[0] || null
  return {
    ...row,
    id: primary.id,
    recipient: primary.recipient,
    recipientName: primary.recipientName,
    recipientType: primary.recipientType,
    gmailLink: primary.gmailLink || row.gmailLink,
    recipients,
    openCount: recipients.reduce((n, r) => n + (r.openCount || 0), 0),
    clickCount: recipients.reduce((n, r) => n + (r.clickCount || 0), 0),
    status: recipients.some((r) => r.status === 'opened' || (r.openCount || 0) > 0) ? 'opened' : row.status,
    firstOpenedAt,
    lastOpenedAt,
    lastClickedAt,
  }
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
