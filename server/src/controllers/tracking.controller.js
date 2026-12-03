import mongoose from 'mongoose'
import { z } from 'zod'
import Tracking from '../models/Tracking.js'
import OpenEvent from '../models/OpenEvent.js'
import { config } from '../config/env.js'
import { createTrackingToken, hashTrackingToken } from '../services/token.service.js'

const createSchema = z.object({
  recipient: z.string().trim().max(2000).default(''),
  subject: z.string().trim().max(998).default(''),
})

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['sent', 'opened']).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['sentAt', 'lastOpenedAt']).default('sentAt'),
})

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Never expose trackingTokenHash (or the raw token).
export const toDto = (t) => ({
  id: String(t._id),
  recipient: t.recipient,
  subject: t.subject,
  status: t.status,
  sentAt: t.sentAt,
  firstOpenedAt: t.firstOpenedAt,
  lastOpenedAt: t.lastOpenedAt ?? null,
  openCount: t.openCount,
})

const SAFE_SELECT = '-trackingTokenHash -userId -__v'

export async function createTracking(req, res) {
  const { recipient, subject } = createSchema.parse(req.body)
  const token = createTrackingToken()

  // userId always comes from the authenticated user, never from the body.
  const tracking = await Tracking.create({
    userId: req.user.id,
    trackingTokenHash: hashTrackingToken(token),
    recipient,
    subject,
    status: 'sent',
    sentAt: new Date(),
  })

  res.status(201).json({
    trackingId: String(tracking._id),
    trackingToken: token, // returned exactly once
    pixelUrl: `${config.apiBaseUrl}/track/${token}.gif`,
    status: tracking.status,
  })
}

export async function listTracking(req, res) {
  const { page, limit, status, q, sort } = listSchema.parse(req.query)
  const filter = { userId: req.user.id, ...(status ? { status } : {}) }
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i')
    filter.$or = [{ recipient: rx }, { subject: rx }]
  }
  const sortSpec = sort === 'lastOpenedAt' ? { lastOpenedAt: -1, sentAt: -1 } : { sentAt: -1 }

  const [items, total] = await Promise.all([
    Tracking.find(filter)
      .sort(sortSpec)
      .skip((page - 1) * limit)
      .limit(limit)
      .select(SAFE_SELECT)
      .lean(),
    Tracking.countDocuments(filter),
  ])

  res.json({
    items: items.map(toDto),
    page,
    limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  })
}

export async function getTracking(req, res) {
  const { id } = req.params
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Not found' })
  const tracking = await Tracking.findOne({ _id: id, userId: req.user.id }).lean()
  if (!tracking) return res.status(404).json({ error: 'Not found' })
  res.json(toDto(tracking))
}

/** Open timeline for one email (owner only). Raw events hold no IP / user agent. */
export async function getTrackingEvents(req, res) {
  const { id } = req.params
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Not found' })
  const tracking = await Tracking.findOne({ _id: id, userId: req.user.id }).select('_id').lean()
  if (!tracking) return res.status(404).json({ error: 'Not found' })
  const events = await OpenEvent.find({ trackingId: tracking._id })
    .sort({ occurredAt: -1 })
    .limit(100)
    .select('occurredAt -_id')
    .lean()
  res.json({ events: events.map((e) => ({ occurredAt: e.occurredAt })) })
}

export async function deleteTracking(req, res) {
  const { id } = req.params
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Not found' })
  const tracking = await Tracking.findOneAndDelete({ _id: id, userId: req.user.id })
  if (!tracking) return res.status(404).json({ error: 'Not found' })
  await OpenEvent.deleteMany({ trackingId: tracking._id })
  res.status(204).end()
}

// ---------- summary endpoints used by the dashboard, popup and Gmail widget ----------

async function computeStats(userId) {
  const uid = new mongoose.Types.ObjectId(userId)
  const day = new Date(Date.now() - 24 * 3600 * 1000)
  const week = new Date(Date.now() - 7 * 24 * 3600 * 1000)
  const [row] = await Tracking.aggregate([
    { $match: { userId: uid } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        opened: { $sum: { $cond: [{ $eq: ['$status', 'opened'] }, 1, 0] } },
        openedLast24h: { $sum: { $cond: [{ $gte: ['$lastOpenedAt', day] }, 1, 0] } },
        sentLast7d: { $sum: { $cond: [{ $gte: ['$sentAt', week] }, 1, 0] } },
        totalOpens: { $sum: '$openCount' },
      },
    },
  ])
  const total = row?.total ?? 0
  const opened = row?.opened ?? 0
  return {
    total,
    opened,
    unopened: total - opened,
    openRate: total ? Math.round((opened / total) * 1000) / 10 : 0,
    openedLast24h: row?.openedLast24h ?? 0,
    sentLast7d: row?.sentLast7d ?? 0,
    totalOpens: row?.totalOpens ?? 0,
  }
}

async function recentOpens(userId, limit) {
  const items = await Tracking.find({ userId, openCount: { $gt: 0 } })
    .sort({ lastOpenedAt: -1 })
    .limit(limit)
    .select(SAFE_SELECT)
    .lean()
  return items.map(toDto)
}

export async function getStats(req, res) {
  res.json(await computeStats(req.user.id))
}

export async function getActivity(req, res) {
  const limit = z.coerce.number().int().min(1).max(50).default(10).parse(req.query.limit)
  res.json({ items: await recentOpens(req.user.id, limit) })
}

/** One call for the Gmail widget / popup: stats + latest opens + recent emails (for ✓ / ✓✓ marks). */
export async function getOverview(req, res) {
  const [stats, activity, recent] = await Promise.all([
    computeStats(req.user.id),
    recentOpens(req.user.id, 10),
    Tracking.find({ userId: req.user.id }).sort({ sentAt: -1 }).limit(100).select(SAFE_SELECT).lean(),
  ])
  res.json({ stats, activity, recent: recent.map(toDto), serverTime: new Date() })
}
