export function timeAgo(value) {
  if (!value) return ''
  const s = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 1000))
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`
  if (s < 86400) return `${Math.round(s / 3600)}h ago`
  if (s < 86400 * 7) return `${Math.round(s / 86400)}d ago`
  return new Date(value).toLocaleDateString()
}

/**
 * A shared pixel can't tell WHICH of several recipients opened an email, so don't claim it.
 * Group emails are tracked per recipient (one record each), so their recipient name is exact.
 */
export function recipientInfo(recipient, name = '') {
  const list = (recipient || '').split(',').map((s) => s.trim()).filter(Boolean)
  return { first: name || list[0] || '', others: Math.max(0, list.length - 1), multiple: list.length > 1 }
}

export const normalizeSubject = (s) =>
  (s || '')
    .replace(/^\s*((re|fwd?|fw)\s*:\s*)+/i, '')
    .trim()
    .toLowerCase()
