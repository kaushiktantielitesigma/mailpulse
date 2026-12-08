import mongoose from 'mongoose'
import { z } from 'zod'
import Tracking from '../models/Tracking.js'
import RecipientTracking from '../models/RecipientTracking.js'

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  filter: z.enum(['opened', 'unopened']).optional(),
})

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Contacts view derived from tracked emails (no mailbox access needed).
 * Prefers RecipientTracking for per-recipient open attribution; falls back to the legacy
 * rule (opens count only when the email string had exactly one recipient).
 */
export async function listContacts(req, res) {
  const { page, limit, q, filter } = querySchema.parse(req.query)
  const userId = new mongoose.Types.ObjectId(req.user.id)

  const recipientRows = await RecipientTracking.aggregate([
    { $match: { userId } },
    {
      $group: {
        _id: '$recipientEmail',
        emailsSent: { $sum: 1 },
        emailsOpened: { $sum: { $cond: [{ $gt: ['$openCount', 0] }, 1, 0] } },
        lastContactedAt: { $max: '$createdAt' },
        lastOpenedAt: { $max: '$lastOpenedAt' },
      },
    },
  ])

  const fromRecipients = new Map(
    recipientRows.map((r) => [
      r._id,
      {
        email: r._id,
        emailsSent: r.emailsSent,
        emailsOpened: r.emailsOpened,
        lastContactedAt: r.lastContactedAt,
        lastOpenedAt: r.lastOpenedAt,
      },
    ]),
  )

  // Legacy emails with no RecipientTracking rows still contribute via Tracking.recipient.
  const trackedWithRecipients = await RecipientTracking.distinct('emailTrackingId', { userId })
  const legacy = await Tracking.aggregate([
    {
      $match: {
        userId,
        ...(trackedWithRecipients.length ? { _id: { $nin: trackedWithRecipients } } : {}),
      },
    },
    {
      $project: {
        parts: { $split: [{ $toLower: '$recipient' }, ','] },
        status: 1,
        sentAt: 1,
        lastOpenedAt: 1,
      },
    },
    { $addFields: { single: { $eq: [{ $size: '$parts' }, 1] } } },
    { $unwind: '$parts' },
    { $addFields: { contact: { $trim: { input: '$parts' } } } },
    { $match: { contact: { $ne: '' } } },
    {
      $group: {
        _id: '$contact',
        emailsSent: { $sum: 1 },
        emailsOpened: {
          $sum: { $cond: [{ $and: ['$single', { $eq: ['$status', 'opened'] }] }, 1, 0] },
        },
        lastContactedAt: { $max: '$sentAt' },
        lastOpenedAt: { $max: { $cond: ['$single', '$lastOpenedAt', null] } },
      },
    },
  ])

  for (const row of legacy) {
    const existing = fromRecipients.get(row._id)
    if (!existing) {
      fromRecipients.set(row._id, {
        email: row._id,
        emailsSent: row.emailsSent,
        emailsOpened: row.emailsOpened,
        lastContactedAt: row.lastContactedAt,
        lastOpenedAt: row.lastOpenedAt,
      })
      continue
    }
    existing.emailsSent += row.emailsSent
    existing.emailsOpened += row.emailsOpened
    if (row.lastContactedAt && (!existing.lastContactedAt || row.lastContactedAt > existing.lastContactedAt)) {
      existing.lastContactedAt = row.lastContactedAt
    }
    if (row.lastOpenedAt && (!existing.lastOpenedAt || row.lastOpenedAt > existing.lastOpenedAt)) {
      existing.lastOpenedAt = row.lastOpenedAt
    }
  }

  let items = [...fromRecipients.values()]
  if (q) {
    const rx = new RegExp(escapeRegex(q.toLowerCase()), 'i')
    items = items.filter((c) => rx.test(c.email))
  }
  if (filter === 'opened') items = items.filter((c) => c.emailsOpened > 0)
  if (filter === 'unopened') items = items.filter((c) => c.emailsOpened === 0)

  items.sort((a, b) => {
    const ta = a.lastContactedAt ? new Date(a.lastContactedAt).getTime() : 0
    const tb = b.lastContactedAt ? new Date(b.lastContactedAt).getTime() : 0
    if (tb !== ta) return tb - ta
    return a.email.localeCompare(b.email)
  })

  const total = items.length
  const pageItems = items.slice((page - 1) * limit, page * limit)

  res.json({
    items: pageItems,
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  })
}
