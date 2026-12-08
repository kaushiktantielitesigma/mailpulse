import { z } from 'zod'

const EMAIL = z.string().trim().toLowerCase().email().max(254)
const TYPE = z.enum(['to', 'cc', 'bcc'])

const recipientSchema = z.object({
  email: EMAIL,
  type: TYPE.default('to'),
})

/**
 * Normalize createTracking recipients from either the structured `recipients` array
 * or the legacy comma-separated `recipient` string.
 * Dedupes by email (first type wins). Caps at 50.
 */
export function normalizeRecipients({ recipients, recipient } = {}) {
  const out = []
  const seen = new Set()

  const push = (email, type) => {
    const parsed = recipientSchema.safeParse({ email, type })
    if (!parsed.success) return
    const e = parsed.data.email
    if (seen.has(e)) return
    seen.add(e)
    out.push({ email: e, type: parsed.data.type })
  }

  if (Array.isArray(recipients)) {
    for (const r of recipients.slice(0, 50)) {
      if (r && typeof r === 'object') push(r.email, r.type || 'to')
      else if (typeof r === 'string') push(r, 'to')
    }
  }

  if (!out.length && typeof recipient === 'string' && recipient.trim()) {
    for (const part of recipient.split(',')) {
      const m = part.match(/[^\s<>,;"']+@[^\s<>,;"']+\.[^\s<>,;"']+/)
      if (m) push(m[0], 'to')
      if (out.length >= 50) break
    }
  }

  return out
}

export function recipientsDisplayString(list) {
  return list.map((r) => r.email).join(', ')
}

export function toRecipientDto(r) {
  return {
    id: String(r._id),
    email: r.recipientEmail,
    type: r.recipientType,
    status: r.status,
    firstOpenedAt: r.firstOpenedAt,
    lastOpenedAt: r.lastOpenedAt,
    openCount: r.openCount,
    pixelHitCount: r.pixelHitCount ?? 0,
    clickCount: r.clickCount ?? 0,
    firstClickedAt: r.firstClickedAt ?? null,
    lastClickedAt: r.lastClickedAt ?? null,
  }
}
