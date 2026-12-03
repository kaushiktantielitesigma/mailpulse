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

/** A pixel can't tell WHICH of several recipients opened an email, so don't claim it. */
export function recipientInfo(recipient) {
  const list = (recipient || '').split(',').map((s) => s.trim()).filter(Boolean)
  return { first: list[0] || '', others: Math.max(0, list.length - 1), multiple: list.length > 1 }
}
export const initialOf = (s) => (s || '').replace(/[^a-z0-9]/gi, '').charAt(0).toUpperCase() || '?'

const COLORS = ['#0f766e', '#2563eb', '#7c3aed', '#db2777', '#d97706', '#475569', '#16a34a']
export const colorFor = (s) => {
  let h = 0
  for (const c of s || '') h = (h * 31 + c.charCodeAt(0)) >>> 0
  return COLORS[h % COLORS.length]
}
