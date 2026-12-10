import mongoose from 'mongoose'
import { z } from 'zod'
import Tracking from '../models/Tracking.js'
import OpenEvent from '../models/OpenEvent.js'
import PixelHitEvent from '../models/PixelHitEvent.js'
import { config } from '../config/env.js'
import Link from '../models/Link.js'
import ClickEvent from '../models/ClickEvent.js'
import EmailGroup from '../models/EmailGroup.js'
import { createTrackingToken, hashTrackingToken } from '../services/token.service.js'
import { MAX_LINKS_PER_EMAIL, sanitizeLinks } from '../services/links.service.js'

const createSchema = z.object({
  recipient: z.string().trim().max(2000).default(''),
  subject: z.string().trim().max(998).default(''),
  // Links found in the email body. Invalid ones (mailto:, javascript:, …) are skipped, not rejected.
  links: z
    .array(z.object({ url: z.string().max(4096), label: z.string().max(1000).optional() }))
    .max(MAX_LINKS_PER_EMAIL)
    .default([]),
  groupFallback: z.enum(['no_permission', 'account_mismatch']).nullish(),
})

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['sent', 'opened', 'clicked']).optional(),
  q: z.string().trim().max(100).optional(),
  sort: z.enum(['sentAt', 'lastOpenedAt']).default('sentAt'),
  groupId: z.string().regex(/^[0-9a-f]{24}$/i).optional(),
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
  clickCount: t.clickCount ?? 0,
  firstClickedAt: t.firstClickedAt ?? null,
  lastClickedAt: t.lastClickedAt ?? null,
  gmailLink: t.gmailLink || null,
  // Group email (one record per recipient): null for single-recipient / older emails.
  groupId: t.groupId ? String(t.groupId) : null,
  recipientName: t.recipientName || '',
  recipientType: t.recipientType || null,
  groupFallback: t.groupFallback || null,
})

const SAFE_SELECT = '-trackingTokenHash -userId -__v'

// Only Gmail's own account page prefix (mail.google.com/mail/u/N/) and a hex Gmail message id are accepted.
const gmailLinkSchema = z.object({
  base: z.string().regex(/^https:\/\/mail\.google\.com\/mail\/u\/\d{1,2}\/$/),
  messageId: z.string().regex(/^[0-9a-f]{10,32}$/i),
})

/** The extension saves the Gmail message link of a sent email (from the sent list). Owner only. */
export async function saveGmailLink(req, res) {
  const { id } = req.params
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Not found' })
  const parsed = gmailLinkSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Invalid Gmail link' })
  const link = `${parsed.data.base}#inbox/${parsed.data.messageId.toLowerCase()}`
  const updated = await Tracking.updateOne({ _id: id, userId: req.user.id }, { $set: { gmailLink: link } })
  if (!updated.matchedCount) return res.status(404).json({ error: 'Not found' })
  res.status(204).end()
}

const SENDER_GRACE_MS = 15_000 // the image can load a moment before the extension notices the thread
const SENDER_HEARTBEAT_MS = 2 * 60_000 // the extension pings every minute; the window lasts 2 minutes past the last ping
const SENDER_CLOSE_MS = 10_000 // after the sender leaves the thread, late loads are still covered briefly
const senderViewSchema = z.object({ closing: z.boolean().optional() })

/**
 * The extension reports that the owner is reading this sent email in Gmail (heartbeat), or has left it (closing).
 * Only changes the sender-view window used by the pixel. Nothing is deleted or counted here.
 */
export async function senderView(req, res) {
  const { id } = req.params
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Not found' })
  const parsed = senderViewSchema.safeParse(req.body ?? {})
  if (!parsed.success) return res.status(400).json({ error: 'Invalid request' })

  const tracking = await Tracking.findOne({ _id: id, userId: req.user.id }).select('senderViewFrom senderViewUntil').lean()
  if (!tracking) return res.status(404).json({ error: 'Not found' })

  const now = Date.now()
  if (parsed.data.closing) {
    await Tracking.updateOne({ _id: id }, { $set: { senderViewUntil: new Date(now + SENDER_CLOSE_MS) } })
    return res.status(204).end()
  }
  const active = !!tracking.senderViewUntil && tracking.senderViewUntil.getTime() > now
  const from = active && tracking.senderViewFrom ? tracking.senderViewFrom : new Date(now - SENDER_GRACE_MS)
  await Tracking.updateOne({ _id: id }, { $set: { senderViewFrom: from, senderViewUntil: new Date(now + SENDER_HEARTBEAT_MS) } })
  res.status(204).end()
}

export async function createTracking(req, res) {
  const { recipient, subject, links, groupFallback } = createSchema.parse(req.body)
  const token = createTrackingToken()

  // userId always comes from the authenticated user, never from the body.
  const tracking = await Tracking.create({
    userId: req.user.id,
    trackingTokenHash: hashTrackingToken(token),
    recipient,
    subject,
    groupFallback: groupFallback ?? null,
    status: 'sent',
    sentAt: new Date(),
  })

  // One opaque redirect token per unique link; the raw token is returned exactly once, only its hash is stored.
  const linkUrls = []
  const valid = sanitizeLinks(links)
  if (valid.length) {
    const prepared = valid.map((l) => ({ ...l, token: createTrackingToken() }))
    await Link.insertMany(
      prepared.map((l) => ({
        trackingId: tracking._id,
        userId: req.user.id,
        tokenHash: hashTrackingToken(l.token),
        url: l.url,
        label: l.label,
      })),
    )
    for (const l of prepared) linkUrls.push({ url: l.url, trackedUrl: `${config.apiBaseUrl}/l/${l.token}` })
  }

  res.status(201).json({
    trackingId: String(tracking._id),
    trackingToken: token, // returned exactly once
    pixelUrl: `${config.apiBaseUrl}/track/${token}.gif`,
    linkUrls,
    status: tracking.status,
  })
}

export async function listTracking(req, res) {
  const { page, limit, status, q, sort, groupId } = listSchema.parse(req.query)
  const filter = {
    userId: req.user.id,
    ...(groupId ? { groupId } : {}),
    ...(status === 'clicked' ? { clickCount: { $gt: 0 } } : status ? { status } : {}),
  }
  if (q) {
    const rx = new RegExp(escapeRegex(q), 'i')
    filter.$or = [{ recipient: rx }, { recipientName: rx }, { subject: rx }]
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
  const clickRows = await ClickEvent.find({ trackingId: tracking._id })
    .sort({ occurredAt: -1 })
    .limit(100)
    .select('linkId occurredAt -_id')
    .lean()
  const links = await Link.find({ _id: { $in: clickRows.map((c) => c.linkId) } }).select('url').lean()
  const urlOf = new Map(links.map((l) => [String(l._id), l.url]))
  res.json({
    events: events.map((e) => ({ occurredAt: e.occurredAt })),
    clicks: clickRows.map((c) => ({ occurredAt: c.occurredAt, url: urlOf.get(String(c.linkId)) ?? '' })),
  })
}

/** Tracked links of one email with their click counts (owner only). The redirect tokens are never exposed. */
export async function getTrackingLinks(req, res) {
  const { id } = req.params
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Not found' })
  const tracking = await Tracking.findOne({ _id: id, userId: req.user.id }).select('_id').lean()
  if (!tracking) return res.status(404).json({ error: 'Not found' })
  const links = await Link.find({ trackingId: tracking._id, userId: req.user.id })
    .sort({ clickCount: -1, createdAt: 1 })
    .select('url label clickCount firstClickedAt lastClickedAt')
    .lean()
  res.json({
    links: links.map((l) => ({
      id: String(l._id),
      url: l.url,
      label: l.label,
      clickCount: l.clickCount,
      firstClickedAt: l.firstClickedAt,
      lastClickedAt: l.lastClickedAt,
    })),
  })
}

export async function deleteTracking(req, res) {
  const { id } = req.params
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Not found' })
  const tracking = await Tracking.findOneAndDelete({ _id: id, userId: req.user.id })
  if (!tracking) return res.status(404).json({ error: 'Not found' })
  await Promise.all([
    OpenEvent.deleteMany({ trackingId: tracking._id }),
    PixelHitEvent.deleteMany({ trackingId: tracking._id }),
    ClickEvent.deleteMany({ trackingId: tracking._id }),
    Link.deleteMany({ trackingId: tracking._id }),
  ])
  // Last recipient of a group removed -> the group goes too.
  if (tracking.groupId && !(await Tracking.exists({ groupId: tracking.groupId }))) {
    await EmailGroup.deleteOne({ _id: tracking.groupId, userId: req.user.id })
  }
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
        clicked: { $sum: { $cond: [{ $gt: ['$clickCount', 0] }, 1, 0] } },
        totalClicks: { $sum: '$clickCount' },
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
    clicked: row?.clicked ?? 0,
    totalClicks: row?.totalClicks ?? 0,
    // Share of opened emails that had at least one link clicked (approximate).
    clickRate: opened ? Math.round((Math.min(row?.clicked ?? 0, opened) / opened) * 1000) / 10 : 0,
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

const who = (t) => ({
  recipient: t?.recipient ?? '',
  recipientName: t?.recipientName || '',
  groupId: t?.groupId ? String(t.groupId) : null,
  recipientType: t?.recipientType || null,
})

const feedSchema = z.object({
  type: z.enum(['all', 'opens', 'clicks']).default('all'),
  limit: z.coerce.number().int().min(1).max(100).default(30),
  before: z.coerce.date().optional(), // cursor: only events older than this
})

/**
 * "Latest activity": one entry per open signal (and, for type=all, one per tracked email sent), newest first.
 * Paginated with a time cursor. Only the signed-in user's own emails are ever read.
 */
export async function getFeed(req, res) {
  const { type, limit, before } = feedSchema.parse(req.query)
  const userId = req.user.id
  const cutoff = before ?? new Date(Date.now() + 60_000)

  const wantOpens = type === 'all' || type === 'opens'
  const wantClicks = type === 'all' || type === 'clicks'
  const wantSent = type === 'all'

  // Opens/clicks belong to this user's emails that have any. Bounded so one account can't force a huge scan.
  const [opened, clicked] = await Promise.all([
    wantOpens
      ? Tracking.find({ userId, openCount: { $gt: 0 } }).sort({ lastOpenedAt: -1 }).limit(1000).select('recipient recipientName groupId recipientType subject').lean()
      : [],
    wantClicks
      ? Tracking.find({ userId, clickCount: { $gt: 0 } }).sort({ lastClickedAt: -1 }).limit(1000).select('recipient recipientName groupId recipientType subject').lean()
      : [],
  ])
  const info = new Map([...opened, ...clicked].map((t) => [String(t._id), t]))

  const [openEvents, clickEvents, sent] = await Promise.all([
    wantOpens
      ? OpenEvent.find({ trackingId: { $in: opened.map((t) => t._id) }, occurredAt: { $lt: cutoff } })
          .sort({ occurredAt: -1 })
          .limit(limit)
          .select('trackingId occurredAt')
          .lean()
      : [],
    wantClicks
      ? ClickEvent.find({ trackingId: { $in: clicked.map((t) => t._id) }, occurredAt: { $lt: cutoff } })
          .sort({ occurredAt: -1 })
          .limit(limit)
          .select('trackingId linkId occurredAt')
          .lean()
      : [],
    // Fetch extra when grouping: one compose with To+CC+BCC becomes several Tracking rows.
    wantSent
      ? Tracking.find({ userId, sentAt: { $lt: cutoff } }).sort({ sentAt: -1 }).limit(limit * 3).select('recipient recipientName groupId recipientType subject sentAt').lean()
      : [],
  ])
  const linkRows = clickEvents.length ? await Link.find({ _id: { $in: clickEvents.map((c) => c.linkId) } }).select('url').lean() : []
  const urlOf = new Map(linkRows.map((l) => [String(l._id), l.url]))

  // One "sent" row per compose: group To/CC/BCC trackings that share groupId.
  const TYPE_ORDER = { TO: 0, CC: 1, BCC: 2 }
  const sentItems = []
  const sentGroupAt = new Map()
  for (const t of sent) {
    const gid = t.groupId ? String(t.groupId) : null
    const person = {
      trackingId: String(t._id),
      recipient: t.recipient,
      recipientName: t.recipientName || '',
      recipientType: t.recipientType || 'TO',
    }
    if (!gid) {
      sentItems.push({ kind: 'sent', at: t.sentAt, trackingId: String(t._id), ...who(t), subject: t.subject, recipients: [person] })
      continue
    }
    const idx = sentGroupAt.get(gid)
    if (idx == null) {
      sentGroupAt.set(gid, sentItems.length)
      sentItems.push({ kind: 'sent', at: t.sentAt, trackingId: String(t._id), ...who(t), subject: t.subject, recipients: [person] })
      continue
    }
    const row = sentItems[idx]
    if (!row.recipients.some((r) => r.trackingId === person.trackingId)) row.recipients.push(person)
    if ((person.recipientType || 'TO') === 'TO' && (row.recipientType || 'TO') !== 'TO') {
      Object.assign(row, { trackingId: String(t._id), ...who(t) })
    }
  }
  for (const row of sentItems) {
    row.recipients.sort((a, b) => (TYPE_ORDER[a.recipientType] ?? 9) - (TYPE_ORDER[b.recipientType] ?? 9))
  }

  // The newest `limit` of the union always sit inside the newest `limit` of each source.
  const items = [
    ...openEvents.map((e) => {
      const t = info.get(String(e.trackingId))
      return { kind: 'open', at: e.occurredAt, trackingId: String(e.trackingId), ...who(t), subject: t?.subject ?? '' }
    }),
    ...clickEvents.map((e) => {
      const t = info.get(String(e.trackingId))
      return {
        kind: 'click',
        at: e.occurredAt,
        trackingId: String(e.trackingId),
        ...who(t),
        subject: t?.subject ?? '',
        url: urlOf.get(String(e.linkId)) ?? '',
      }
    }),
    ...sentItems,
  ]
    .sort((a, b) => new Date(b.at) - new Date(a.at))
    .slice(0, limit)

  res.json({ items, nextBefore: items.length === limit ? items[items.length - 1].at : null })
}

/**
 * Raw material for the Insights tab (last 30 days). Timestamps are returned as-is so the browser can bucket
 * them by hour / day in the user's own time zone.
 */
export async function getInsights(req, res) {
  const userId = new mongoose.Types.ObjectId(req.user.id)
  const since = new Date(Date.now() - 30 * 24 * 3600 * 1000)

  const [stats, sent, openedRecently, firstOpens] = await Promise.all([
    computeStats(req.user.id),
    Tracking.find({ userId, sentAt: { $gte: since } }).sort({ sentAt: -1 }).limit(2000).select('sentAt -_id').lean(),
    Tracking.find({ userId, lastOpenedAt: { $gte: since } }).limit(2000).select('_id').lean(),
    Tracking.find({ userId, firstOpenedAt: { $ne: null }, sentAt: { $gte: since } })
      .sort({ sentAt: -1 })
      .limit(2000)
      .select('sentAt firstOpenedAt -_id')
      .lean(),
  ])
  const opens = await OpenEvent.find({
    trackingId: { $in: openedRecently.map((t) => t._id) },
    occurredAt: { $gte: since },
  })
    .sort({ occurredAt: -1 })
    .limit(5000)
    .select('occurredAt -_id')
    .lean()

  // Link clicks in the same window, and the most clicked links.
  const clickedRecently = await Tracking.find({ userId, lastClickedAt: { $gte: since } }).limit(2000).select('_id').lean()
  const clickRows = await ClickEvent.find({
    trackingId: { $in: clickedRecently.map((t) => t._id) },
    occurredAt: { $gte: since },
  })
    .sort({ occurredAt: -1 })
    .limit(5000)
    .select('linkId occurredAt -_id')
    .lean()
  const perLink = new Map()
  for (const c of clickRows) perLink.set(String(c.linkId), (perLink.get(String(c.linkId)) ?? 0) + 1)
  const topIds = [...perLink.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  const topLinkDocs = topIds.length ? await Link.find({ _id: { $in: topIds.map(([id]) => id) } }).select('url').lean() : []
  const topUrl = new Map(topLinkDocs.map((l) => [String(l._id), l.url]))

  res.json({
    since,
    stats,
    sent: sent.map((s) => s.sentAt),
    opens: opens.map((o) => o.occurredAt),
    clicks: clickRows.map((c) => c.occurredAt),
    topLinks: topIds.map(([id, clicks]) => ({ url: topUrl.get(id) ?? '', clicks })).filter((l) => l.url),
    firstOpens: firstOpens.map((f) => ({ sentAt: f.sentAt, firstOpenedAt: f.firstOpenedAt })),
  })
}

/** One call for the Gmail widget / popup: stats + latest opens + recent emails (for ✓ / ✓✓ marks). */
export async function getOverview(req, res) {
  const [stats, activity, recent, clicks] = await Promise.all([
    computeStats(req.user.id),
    recentOpens(req.user.id, 10),
    Tracking.find({ userId: req.user.id }).sort({ sentAt: -1 }).limit(100).select(SAFE_SELECT).lean(),
    Tracking.find({ userId: req.user.id, clickCount: { $gt: 0 } }).sort({ lastClickedAt: -1 }).limit(10).select(SAFE_SELECT).lean(),
  ])
  res.json({ stats, activity, recent: recent.map(toDto), clicks: clicks.map(toDto), serverTime: new Date() })
}
