import crypto from 'node:crypto'
import mongoose from 'mongoose'
import { z } from 'zod'
import Tracking from '../models/Tracking.js'
import EmailGroup from '../models/EmailGroup.js'
import Link from '../models/Link.js'
import User from '../models/User.js'
import OpenEvent from '../models/OpenEvent.js'
import ClickEvent from '../models/ClickEvent.js'
import { config } from '../config/env.js'
import { createTrackingToken, hashTrackingToken } from '../services/token.service.js'
import { MAX_LINKS_PER_EMAIL, normalizeLinkUrl } from '../services/links.service.js'
import { open } from '../services/secretBox.service.js'
import {
  GmailError,
  accessTokenFor,
  buildMime,
  deleteMessage,
  findByMessageId,
  formatAddress,
  gmailConfigured,
  insertSent,
  sendRaw,
} from '../services/gmail.service.js'
import { smtpTransport } from '../services/smtp.service.js'
import { EMPTY_GMAIL_SEND } from '../services/gmailGrant.service.js'
import { toDto } from './tracking.controller.js'

// The extension sends ONE html template. Placeholders are swapped per recipient on the server, so every
// copy carries its own pixel and its own link tokens.
export const PIXEL_PLACEHOLDER = 'https://mailpulse.invalid/p.gif'
export const linkPlaceholder = (i) => `https://mailpulse.invalid/l/${i}?mp=1`
const LINK_PLACEHOLDER_RE = /https:\/\/mailpulse\.invalid\/l\/(\d{1,2})\?mp=1/g
const PIXEL_IMG_RE = /<img\b[^>]*mailpulse\.invalid\/p\.gif[^>]*>/gi

export const MAX_GROUP_RECIPIENTS = 20
const SEND_CONCURRENCY = 4

const emailRe = /^[^\s@<>,;"']+@[^\s@<>,;"']+\.[^\s@<>,;"']+$/
const sendSchema = z.object({
  subject: z.string().trim().max(998).default(''),
  fromEmail: z.string().trim().toLowerCase().regex(emailRe),
  fromName: z.string().trim().max(200).default(''),
  gmailBase: z.string().regex(/^https:\/\/mail\.google\.com\/mail\/u\/\d{1,2}\/$/).optional(),
  html: z.string().min(1).max(2_000_000),
  links: z
    .array(z.object({ url: z.string().max(4096), label: z.string().max(1000).optional() }))
    .max(MAX_LINKS_PER_EMAIL)
    .default([]),
  recipients: z
    .array(
      z.object({
        email: z.string().trim().toLowerCase().regex(emailRe).max(254),
        name: z.string().trim().max(200).default(''),
        type: z.enum(['TO', 'CC', 'BCC']).default('TO'),
      }),
    )
    .min(2)
    .max(MAX_GROUP_RECIPIENTS),
})

const fail = (res, status, code, error) => res.status(status).json({ code, error })

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      out[i] = await fn(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

/** Personalised html for one recipient: own pixel, own link tokens. */
export function personalize(html, pixelUrl, linkTargets) {
  return html
    .split(PIXEL_PLACEHOLDER)
    .join(pixelUrl)
    .replace(LINK_PLACEHOLDER_RE, (_m, i) => linkTargets[Number(i)] ?? '#')
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** The sender's copy: no tracking pixel, original links. */
export function cleanCopy(html, originalLinks) {
  return personalize(html.replace(PIXEL_IMG_RE, ''), '', originalLinks)
}

/**
 * Gmail saves every SMTP-sent copy in the sender's Sent folder. Replace them with ONE clean message (all
 * recipients incl. Bcc, no pixel), so Sent looks exactly like a normal send. Returns the kept message id.
 */
async function keepOneSentCopy(accessToken, messageId, raw) {
  let ids = []
  for (let i = 0; i < 5 && !ids.length; i++) {
    if (i) await sleep(400 * i)
    ids = await findByMessageId(accessToken, messageId)
  }
  for (const id of ids) await deleteMessage(accessToken, id)
  const kept = await insertSent(accessToken, raw)
  for (const id of await findByMessageId(accessToken, messageId)) {
    if (id !== kept.id) await deleteMessage(accessToken, id) // a copy that landed late
  }
  return kept.id
}

/**
 * "normal" mode: every recipient gets a copy that shows the real To / Cc (envelope = that one recipient), with
 * their own pixel. Same Message-ID on every copy, so replies thread with the sender's single Sent message.
 */
async function sendNormal({ g, accessToken, body, recipients, prepared, links }) {
  const list = (type) => recipients.filter((r) => r.type === type).map((r) => formatAddress(r.email, r.name)).join(', ')
  const headers = {
    from: formatAddress(g.email, body.fromName),
    to: list('TO'),
    cc: list('CC'),
    subject: body.subject,
    messageId: `<mailpulse.${crypto.randomBytes(12).toString('hex')}@${g.email.split('@')[1]}>`,
    date: new Date(),
  }
  const messages = prepared.map(({ r, html }) => ({ to: r.email, raw: buildMime({ ...headers, html }) }))
  let results
  try {
    results = await smtpTransport.sendAll({ user: g.email, accessToken, messages })
  } catch (err) {
    results = messages.map(() => ({ ok: false, error: err.message }))
  }

  let sentId = ''
  if (results.some((r) => r.ok)) {
    try {
      const raw = buildMime({ ...headers, bcc: list('BCC'), html: cleanCopy(body.html, links.map((l) => l.original)) })
      sentId = await keepOneSentCopy(accessToken, headers.messageId, raw)
    } catch (err) {
      // Delivery already happened: only the Sent folder tidy-up failed (several copies stay in Sent).
      console.error('Group send: Sent folder clean-up failed:', err.message)
    }
  }
  return results.map((r) => ({ ...r, id: sentId }))
}

/** "split" mode: one Gmail API copy per recipient; each copy lists only that recipient. */
async function sendSplit({ accessToken, body, prepared }) {
  return mapLimit(prepared, SEND_CONCURRENCY, async ({ r, html }) => {
    try {
      const sent = await sendRaw(accessToken, buildMime({ to: formatAddress(r.email, r.name), subject: body.subject, html }))
      return { ok: true, id: sent.id }
    } catch (err) {
      return { ok: false, error: err.message }
    }
  })
}

/**
 * Group email: one Tracking per recipient, one copy per recipient with its own pixel. Pixel classification,
 * notifications and the dashboard then work per recipient unchanged.
 */
export async function sendGroup(req, res) {
  const body = sendSchema.parse(req.body)
  if (!body.html.includes(PIXEL_PLACEHOLDER)) return fail(res, 400, 'BAD_TEMPLATE', 'The email template has no tracking pixel placeholder')

  // One copy per address: the same person listed twice (To and CC) gets one email.
  const seen = new Set()
  const recipients = body.recipients.filter((r) => !seen.has(r.email) && seen.add(r.email))
  if (recipients.length < 2) return fail(res, 400, 'NOT_A_GROUP', 'A group email needs at least two different recipients')

  if (!gmailConfigured()) return fail(res, 501, 'GMAIL_NOT_CONFIGURED', 'Group tracking is not configured on this server')
  const user = await User.findById(req.user.id).select('gmailSend').lean()
  const g = user?.gmailSend
  if (!g?.email || !g?.refreshTokenEnc) return fail(res, 409, 'GMAIL_NOT_CONNECTED', 'Gmail permission was not given, so each recipient cannot be tracked')
  if (g.email !== body.fromEmail) {
    return fail(res, 409, 'GMAIL_ACCOUNT_MISMATCH', `Group tracking is connected for ${g.email}, not ${body.fromEmail}`)
  }

  // Token first: if Gmail access is gone, nothing is created and the extension falls back to a normal send.
  let accessToken
  try {
    accessToken = await accessTokenFor(open(g.refreshTokenEnc))
  } catch (err) {
    if (err instanceof GmailError) {
      if (err.code === 'GMAIL_NOT_CONNECTED') {
        await User.updateOne({ _id: req.user.id }, { $set: { gmailSend: EMPTY_GMAIL_SEND } })
      }
      return fail(res, err.status, err.code, err.message)
    }
    return fail(res, 409, 'GMAIL_NOT_CONNECTED', 'Gmail permission is no longer valid. Give it again from the MailPulse dashboard')
  }

  const now = new Date()
  const group = await EmailGroup.create({ userId: req.user.id, subject: body.subject, sentAt: now, recipientCount: recipients.length })

  // Valid links get a redirect token per recipient; anything else keeps its original URL.
  const links = body.links.map((l) => ({ url: normalizeLinkUrl(l.url), original: l.url, label: String(l.label ?? '').trim().slice(0, 200) }))

  const prepared = []
  for (const r of recipients) {
    const token = createTrackingToken()
    const tracking = await Tracking.create({
      userId: req.user.id,
      trackingTokenHash: hashTrackingToken(token),
      recipient: r.email,
      recipientName: r.name,
      recipientType: r.type,
      groupId: group._id,
      subject: body.subject,
      status: 'sent',
      sentAt: now,
    })
    const targets = []
    const linkDocs = []
    for (const l of links) {
      if (!l.url) {
        targets.push(l.original)
        continue
      }
      const linkToken = createTrackingToken()
      linkDocs.push({ trackingId: tracking._id, userId: req.user.id, tokenHash: hashTrackingToken(linkToken), url: l.url, label: l.label })
      targets.push(`${config.apiBaseUrl}/l/${linkToken}`)
    }
    if (linkDocs.length) await Link.insertMany(linkDocs)
    prepared.push({ r, tracking, html: personalize(body.html, `${config.apiBaseUrl}/track/${token}.gif`, targets) })
  }

  const mode = g.mode === 'normal' ? 'normal' : 'split' // older connections were gmail.send only
  const delivery =
    mode === 'normal'
      ? await sendNormal({ g, accessToken, body, recipients, prepared, links })
      : await sendSplit({ accessToken, body, prepared })

  const results = await Promise.all(
    prepared.map(async ({ r, tracking }, i) => {
      const d = delivery[i]
      if (!d.ok) {
        // Not sent -> no record (no phantom "never opened" row).
        await Promise.all([Tracking.deleteOne({ _id: tracking._id }), Link.deleteMany({ trackingId: tracking._id })])
        return { ok: false, email: r.email, name: r.name, type: r.type, error: d.error }
      }
      const id = /^[0-9a-f]{10,32}$/i.test(d.id || '') ? d.id.toLowerCase() : ''
      await Tracking.updateOne(
        { _id: tracking._id },
        { $set: { sentAt: new Date(), gmailMessageId: id, ...(id && body.gmailBase ? { gmailLink: `${body.gmailBase}#inbox/${id}` } : {}) } },
      )
      return { ok: true, trackingId: String(tracking._id), email: r.email, name: r.name, type: r.type }
    }),
  )

  const sent = results.filter((x) => x.ok).map(({ ok, error, ...rest }) => rest)
  const failed = results.filter((x) => !x.ok).map(({ ok, trackingId, ...rest }) => rest)
  if (!sent.length) {
    await EmailGroup.deleteOne({ _id: group._id })
    return res.status(502).json({ code: 'GMAIL_SEND_FAILED', error: failed[0]?.error || 'Gmail did not accept the email', failed })
  }
  if (failed.length) await EmailGroup.updateOne({ _id: group._id }, { $set: { recipientCount: sent.length } })
  res.status(201).json({ groupId: String(group._id), mode, sent, failed })
}

/** One group email: every recipient with their own open status, first opener first. Owner only. */
export async function getGroup(req, res) {
  const { groupId } = req.params
  if (!mongoose.isValidObjectId(groupId)) return res.status(404).json({ error: 'Not found' })
  const group = await EmailGroup.findOne({ _id: groupId, userId: req.user.id }).lean()
  if (!group) return res.status(404).json({ error: 'Not found' })
  const members = await Tracking.find({ groupId: group._id, userId: req.user.id }).select('-trackingTokenHash -userId -__v').lean()
  const ORDER = { TO: 0, CC: 1, BCC: 2 }
  members.sort((a, b) => {
    if (a.firstOpenedAt && b.firstOpenedAt) return new Date(a.firstOpenedAt) - new Date(b.firstOpenedAt)
    if (a.firstOpenedAt || b.firstOpenedAt) return a.firstOpenedAt ? -1 : 1
    return (ORDER[a.recipientType] ?? 0) - (ORDER[b.recipientType] ?? 0)
  })
  // Who opened in which order (all qualifying opens, oldest first).
  const opens = await OpenEvent.find({ trackingId: { $in: members.map((m) => m._id) } })
    .sort({ occurredAt: 1 })
    .limit(500)
    .select('trackingId occurredAt -_id')
    .lean()
  // Every recipient has their own redirect token per link, so a click names the person and the link.
  const memberIds = members.map((m) => m._id)
  const [linkDocs, clickRows] = await Promise.all([
    Link.find({ trackingId: { $in: memberIds } }).select('trackingId url label clickCount firstClickedAt lastClickedAt').lean(),
    ClickEvent.find({ trackingId: { $in: memberIds } }).sort({ occurredAt: 1 }).limit(500).select('trackingId linkId occurredAt -_id').lean(),
  ])
  const linkById = new Map(linkDocs.map((l) => [String(l._id), l]))
  // One row per link of the email, with who clicked it, how often and when.
  const byUrl = new Map()
  for (const l of linkDocs) {
    const row = byUrl.get(l.url) ?? { url: l.url, label: l.label || '', totalClicks: 0, recipients: [] }
    if (!row.label && l.label) row.label = l.label
    if (l.clickCount > 0) {
      row.totalClicks += l.clickCount
      row.recipients.push({
        trackingId: String(l.trackingId),
        clickCount: l.clickCount,
        firstClickedAt: l.firstClickedAt,
        lastClickedAt: l.lastClickedAt,
      })
    }
    byUrl.set(l.url, row)
  }
  for (const row of byUrl.values()) row.recipients.sort((a, b) => new Date(a.firstClickedAt) - new Date(b.firstClickedAt))
  res.json({
    group: { id: String(group._id), subject: group.subject, sentAt: group.sentAt, recipientCount: members.length },
    opened: members.filter((m) => m.openCount > 0).length,
    clicked: members.filter((m) => (m.clickCount ?? 0) > 0).length,
    recipients: members.map(toDto),
    opens: opens.map((o) => ({ trackingId: String(o.trackingId), occurredAt: o.occurredAt })),
    links: [...byUrl.values()].sort((a, b) => b.totalClicks - a.totalClicks),
    clicks: clickRows.map((c) => {
      const l = linkById.get(String(c.linkId))
      return { trackingId: String(c.trackingId), occurredAt: c.occurredAt, url: l?.url ?? '', label: l?.label ?? '' }
    }),
  })
}
