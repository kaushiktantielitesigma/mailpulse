import mongoose from 'mongoose'
import { z } from 'zod'
import Tracking from '../models/Tracking.js'
import RecipientTracking from '../models/RecipientTracking.js'
import OpenEvent from '../models/OpenEvent.js'
import PixelHitEvent from '../models/PixelHitEvent.js'
import { config } from '../config/env.js'
import Link from '../models/Link.js'
import ClickEvent from '../models/ClickEvent.js'
import { createTrackingToken, hashTrackingToken } from '../services/token.service.js'
import { MAX_LINKS_PER_EMAIL, sanitizeLinks } from '../services/links.service.js'
import {
  normalizeRecipients,
  recipientsDisplayString,
  toRecipientDto,
} from '../services/recipients.service.js'

const createSchema = z.object({
  recipient: z.string().trim().max(2000).default(''),
  // Structured To/CC/BCC list. When present, drives per-recipient tokens.
  recipients: z
    .array(
      z.object({
        email: z.string().trim().max(254),
        type: z.enum(['to', 'cc', 'bcc']).optional(),
      }),
    )
    .max(50)
    .optional(),
  subject: z.string().trim().max(998).default(''),
  // true (default): one shared pixel/links in a normal Gmail send (To/CC/BCC). No per-person attribution.
  // false: per-recipient tokens for personalized Gmail API copies (optional advanced path).
  sharedPixel: z.boolean().optional().default(true),
  // Links found in the email body. Invalid ones (mailto:, javascript:, …) are skipped, not rejected.
  links: z
    .array(z.object({ url: z.string().max(4096), label: z.string().max(1000).optional() }))
    .max(MAX_LINKS_PER_EMAIL)
    .default([]),
})

const listSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['sent', 'opened', 'clicked']).optional(),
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
  clickCount: t.clickCount ?? 0,
  firstClickedAt: t.firstClickedAt ?? null,
  lastClickedAt: t.lastClickedAt ?? null,
  gmailLink: t.gmailLink || null,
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
  const body = createSchema.parse(req.body)
  const people = normalizeRecipients(body)
  const subject = body.subject
  const valid = sanitizeLinks(body.links)
  // Default shared: normal Gmail Send with one body. Personalized needs Gmail API (opt-in).
  const personalized = people.length > 1 && body.sharedPixel === false

  // Parent token: embedded for shared/single native Gmail send.
  // For personalized multi-send, each copy uses its own recipient token (parent unused in MIME).
  const parentToken = createTrackingToken()
  const display = people.length ? recipientsDisplayString(people) : body.recipient

  const tracking = await Tracking.create({
    userId: req.user.id,
    trackingTokenHash: hashTrackingToken(parentToken),
    recipient: display,
    subject,
    status: 'sent',
    sentAt: new Date(),
  })

  // Always create RecipientTracking rows when we know at least one address.
  const recipientPayload = []
  const recipientDocs = []
  for (const p of people) {
    // Single: recipient hash matches the embedded parent token.
    // Shared multi: recipients get unused unique hashes; only Tracking.trackingTokenHash is embedded
    //   so opens stay email-level (cannot tell which CC address opened).
    // Personalized multi: each recipient gets its own embeddable token.
    let token
    if (personalized) token = createTrackingToken()
    else if (people.length === 1) token = parentToken
    else token = createTrackingToken()
    recipientDocs.push({
      emailTrackingId: tracking._id,
      userId: req.user.id,
      recipientEmail: p.email,
      recipientType: p.type,
      pixelTokenHash: hashTrackingToken(token),
      status: 'sent',
    })
    recipientPayload.push({ email: p.email, type: p.type, token })
  }

  const insertedRecipients = recipientDocs.length
    ? await RecipientTracking.insertMany(recipientDocs)
    : []

  const byEmail = new Map(insertedRecipients.map((r) => [r.recipientEmail, r]))
  const recipientsOut = []
  const linkUrls = [] // shared / single-recipient shape
  const linkRows = []

  if (!personalized) {
    // One shared redirect token per unique URL (native Gmail Send — To/CC/BCC).
    const prepared = valid.map((l) => ({ ...l, token: createTrackingToken() }))
    if (prepared.length) {
      const recipientId = insertedRecipients.length === 1 ? insertedRecipients[0]._id : null
      await Link.insertMany(
        prepared.map((l) => ({
          trackingId: tracking._id,
          recipientTrackingId: recipientId,
          userId: req.user.id,
          tokenHash: hashTrackingToken(l.token),
          url: l.url,
          label: l.label,
        })),
      )
      for (const l of prepared) linkUrls.push({ url: l.url, trackedUrl: `${config.apiBaseUrl}/l/${l.token}` })
    }
    for (const [i, rp] of recipientPayload.entries()) {
      recipientsOut.push({
        id: String(insertedRecipients[i]._id),
        email: rp.email,
        type: rp.type,
        pixelUrl: `${config.apiBaseUrl}/track/${parentToken}.gif`,
        linkUrls,
      })
    }
  } else {
    // Per-recipient pixel + per-recipient redirect tokens (personalized Gmail API copies).
    for (const rp of recipientPayload) {
      const doc = byEmail.get(rp.email)
      const perLinks = []
      for (const l of valid) {
        const token = createTrackingToken()
        linkRows.push({
          trackingId: tracking._id,
          recipientTrackingId: doc._id,
          userId: req.user.id,
          tokenHash: hashTrackingToken(token),
          url: l.url,
          label: l.label,
        })
        perLinks.push({ url: l.url, trackedUrl: `${config.apiBaseUrl}/l/${token}` })
      }
      recipientsOut.push({
        id: String(doc._id),
        email: rp.email,
        type: rp.type,
        pixelUrl: `${config.apiBaseUrl}/track/${rp.token}.gif`,
        linkUrls: perLinks,
      })
    }
    if (linkRows.length) await Link.insertMany(linkRows)
  }

  const primaryPixel = `${config.apiBaseUrl}/track/${parentToken}.gif`

  res.status(201).json({
    trackingId: String(tracking._id),
    trackingToken: personalized ? undefined : parentToken,
    pixelUrl: personalized ? null : primaryPixel,
    linkUrls: personalized ? undefined : linkUrls,
    recipients: recipientsOut,
    multiRecipient: people.length > 1,
    personalized,
    status: tracking.status,
  })
}

export async function listTracking(req, res) {
  const { page, limit, status, q, sort } = listSchema.parse(req.query)
  const filter = {
    userId: req.user.id,
    ...(status === 'clicked' ? { clickCount: { $gt: 0 } } : status ? { status } : {}),
  }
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
  const recipients = await RecipientTracking.find({ emailTrackingId: tracking._id, userId: req.user.id })
    .sort({ recipientType: 1, recipientEmail: 1 })
    .lean()
  res.json({ ...toDto(tracking), recipients: recipients.map(toRecipientDto) })
}

/** Open timeline for one email (owner only). Raw events hold no IP / user agent. */
export async function getTrackingEvents(req, res) {
  const { id } = req.params
  if (!mongoose.isValidObjectId(id)) return res.status(404).json({ error: 'Not found' })
  const tracking = await Tracking.findOne({ _id: id, userId: req.user.id }).select('_id').lean()
  if (!tracking) return res.status(404).json({ error: 'Not found' })
  const recipients = await RecipientTracking.find({ emailTrackingId: tracking._id }).lean()
  const emailOf = new Map(recipients.map((r) => [String(r._id), r.recipientEmail]))
  const typeOf = new Map(recipients.map((r) => [String(r._id), r.recipientType]))

  const [events, clickRows, pixelHits] = await Promise.all([
    OpenEvent.find({ trackingId: tracking._id })
      .sort({ occurredAt: -1 })
      .limit(100)
      .select('occurredAt recipientTrackingId')
      .lean(),
    ClickEvent.find({ trackingId: tracking._id })
      .sort({ occurredAt: -1 })
      .limit(100)
      .select('linkId occurredAt recipientTrackingId')
      .lean(),
    PixelHitEvent.find({ trackingId: tracking._id })
      .sort({ occurredAt: -1 })
      .limit(100)
      .select('occurredAt classification recipientTrackingId')
      .lean(),
  ])
  const links = await Link.find({ _id: { $in: clickRows.map((c) => c.linkId) } }).select('url label').lean()
  const urlOf = new Map(links.map((l) => [String(l._id), l.url]))
  const labelOf = new Map(links.map((l) => [String(l._id), l.label]))
  res.json({
    events: events.map((e) => ({
      occurredAt: e.occurredAt,
      recipientId: e.recipientTrackingId ? String(e.recipientTrackingId) : null,
      recipientEmail: e.recipientTrackingId ? emailOf.get(String(e.recipientTrackingId)) || null : null,
    })),
    clicks: clickRows.map((c) => ({
      occurredAt: c.occurredAt,
      url: urlOf.get(String(c.linkId)) ?? '',
      label: labelOf.get(String(c.linkId)) ?? '',
      recipientId: c.recipientTrackingId ? String(c.recipientTrackingId) : null,
      recipientEmail: c.recipientTrackingId ? emailOf.get(String(c.recipientTrackingId)) || null : null,
    })),
    pixelHits: pixelHits.map((h) => ({
      occurredAt: h.occurredAt,
      classification: h.classification,
      recipientId: h.recipientTrackingId ? String(h.recipientTrackingId) : null,
      recipientEmail: h.recipientTrackingId ? emailOf.get(String(h.recipientTrackingId)) || null : null,
      recipientType: h.recipientTrackingId ? typeOf.get(String(h.recipientTrackingId)) || null : null,
    })),
    recipients: recipients.map(toRecipientDto),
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
    .select('url label clickCount firstClickedAt lastClickedAt recipientTrackingId')
    .lean()

  // Aggregate by destination URL for the summary list; keep per-recipient rows in `byRecipient`.
  const byUrl = new Map()
  for (const l of links) {
    const key = l.url
    const row = byUrl.get(key) || {
      id: String(l._id),
      url: l.url,
      label: l.label,
      clickCount: 0,
      firstClickedAt: null,
      lastClickedAt: null,
      byRecipient: [],
    }
    row.clickCount += l.clickCount
    if (l.firstClickedAt && (!row.firstClickedAt || l.firstClickedAt < row.firstClickedAt)) {
      row.firstClickedAt = l.firstClickedAt
    }
    if (l.lastClickedAt && (!row.lastClickedAt || l.lastClickedAt > row.lastClickedAt)) {
      row.lastClickedAt = l.lastClickedAt
    }
    if (l.recipientTrackingId) {
      row.byRecipient.push({
        recipientId: String(l.recipientTrackingId),
        clickCount: l.clickCount,
        firstClickedAt: l.firstClickedAt,
        lastClickedAt: l.lastClickedAt,
      })
    }
    byUrl.set(key, row)
  }
  res.json({ links: [...byUrl.values()] })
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
    RecipientTracking.deleteMany({ emailTrackingId: tracking._id }),
  ])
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
      ? Tracking.find({ userId, openCount: { $gt: 0 } }).sort({ lastOpenedAt: -1 }).limit(1000).select('recipient subject').lean()
      : [],
    wantClicks
      ? Tracking.find({ userId, clickCount: { $gt: 0 } }).sort({ lastClickedAt: -1 }).limit(1000).select('recipient subject').lean()
      : [],
  ])
  const info = new Map([...opened, ...clicked].map((t) => [String(t._id), t]))

  const [openEvents, clickEvents, sent] = await Promise.all([
    wantOpens
      ? OpenEvent.find({ trackingId: { $in: opened.map((t) => t._id) }, occurredAt: { $lt: cutoff } })
          .sort({ occurredAt: -1 })
          .limit(limit)
          .select('trackingId occurredAt recipientTrackingId')
          .lean()
      : [],
    wantClicks
      ? ClickEvent.find({ trackingId: { $in: clicked.map((t) => t._id) }, occurredAt: { $lt: cutoff } })
          .sort({ occurredAt: -1 })
          .limit(limit)
          .select('trackingId linkId occurredAt recipientTrackingId')
          .lean()
      : [],
    wantSent
      ? Tracking.find({ userId, sentAt: { $lt: cutoff } }).sort({ sentAt: -1 }).limit(limit).select('recipient subject sentAt').lean()
      : [],
  ])
  const linkRows = clickEvents.length ? await Link.find({ _id: { $in: clickEvents.map((c) => c.linkId) } }).select('url').lean() : []
  const urlOf = new Map(linkRows.map((l) => [String(l._id), l.url]))
  const recipientIds = [
    ...openEvents.map((e) => e.recipientTrackingId).filter(Boolean),
    ...clickEvents.map((e) => e.recipientTrackingId).filter(Boolean),
  ]
  const recipientDocs = recipientIds.length
    ? await RecipientTracking.find({ _id: { $in: recipientIds } }).select('recipientEmail').lean()
    : []
  const recipientEmailOf = new Map(recipientDocs.map((r) => [String(r._id), r.recipientEmail]))

  // The newest `limit` of the union always sit inside the newest `limit` of each source.
  const items = [
    ...openEvents.map((e) => {
      const t = info.get(String(e.trackingId))
      const who = e.recipientTrackingId ? recipientEmailOf.get(String(e.recipientTrackingId)) : null
      return {
        kind: 'open',
        at: e.occurredAt,
        trackingId: String(e.trackingId),
        recipient: who || t?.recipient || '',
        subject: t?.subject ?? '',
      }
    }),
    ...clickEvents.map((e) => {
      const t = info.get(String(e.trackingId))
      const who = e.recipientTrackingId ? recipientEmailOf.get(String(e.recipientTrackingId)) : null
      return {
        kind: 'click',
        at: e.occurredAt,
        trackingId: String(e.trackingId),
        recipient: who || t?.recipient || '',
        subject: t?.subject ?? '',
        url: urlOf.get(String(e.linkId)) ?? '',
      }
    }),
    ...sent.map((t) => ({ kind: 'sent', at: t.sentAt, trackingId: String(t._id), recipient: t.recipient, subject: t.subject })),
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

  // Recent recipient-level activity for per-recipient Chrome notifications (additive; email DTOs unchanged).
  const recentIds = recent.map((t) => t._id)
  const recipientRows = recentIds.length
    ? await RecipientTracking.find({
        emailTrackingId: { $in: recentIds },
        userId: req.user.id,
        $or: [{ openCount: { $gt: 0 } }, { clickCount: { $gt: 0 } }],
      })
        .sort({ lastOpenedAt: -1, lastClickedAt: -1 })
        .limit(40)
        .lean()
    : []
  const subjectOf = new Map(recent.map((t) => [String(t._id), t.subject]))
  const recipientActivity = recipientRows.map((r) => ({
    ...toRecipientDto(r),
    trackingId: String(r.emailTrackingId),
    subject: subjectOf.get(String(r.emailTrackingId)) || '',
  }))

  res.json({
    stats,
    activity,
    recent: recent.map(toDto),
    clicks: clicks.map(toDto),
    recipientActivity,
    serverTime: new Date(),
  })
}
