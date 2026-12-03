import mongoose from 'mongoose'
import { z } from 'zod'
import Tracking from '../models/Tracking.js'

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  q: z.string().trim().max(100).optional(),
  filter: z.enum(['opened', 'unopened']).optional(),
})

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Contacts view derived from tracked emails (no mailbox access needed).
 * Open attribution is only made for emails with exactly ONE recipient: with several recipients a
 * pixel request cannot tell us WHO opened it, so those emails count as "contacted" only.
 */
export async function listContacts(req, res) {
  const { page, limit, q, filter } = querySchema.parse(req.query)
  const userId = new mongoose.Types.ObjectId(req.user.id)

  const pipeline = [
    { $match: { userId } },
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
  ]

  const post = []
  if (q) post.push({ $match: { _id: { $regex: escapeRegex(q.toLowerCase()) } } })
  if (filter === 'opened') post.push({ $match: { emailsOpened: { $gt: 0 } } })
  if (filter === 'unopened') post.push({ $match: { emailsOpened: 0 } })

  const [result] = await Tracking.aggregate([
    ...pipeline,
    ...post,
    {
      $facet: {
        items: [
          { $sort: { lastContactedAt: -1, _id: 1 } },
          { $skip: (page - 1) * limit },
          { $limit: limit },
        ],
        total: [{ $count: 'n' }],
      },
    },
  ])

  const total = result.total[0]?.n ?? 0
  res.json({
    items: result.items.map((c) => ({
      email: c._id,
      emailsSent: c.emailsSent,
      emailsOpened: c.emailsOpened,
      lastContactedAt: c.lastContactedAt,
      lastOpenedAt: c.lastOpenedAt,
    })),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  })
}
