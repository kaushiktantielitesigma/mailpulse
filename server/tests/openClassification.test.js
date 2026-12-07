import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import Tracking from '../src/models/Tracking.js'
import OpenEvent from '../src/models/OpenEvent.js'
import PixelHitEvent from '../src/models/PixelHitEvent.js'
import { config } from '../src/config/env.js'
import {
  CLASSIFICATIONS,
  classifyPixelHit,
  looksLikeImageProxy,
  looksLikeKnownScanner,
  looksLikeLegacyBotUa,
} from '../src/services/openClassification.service.js'

let mongod
let app
let savedOpenWindow
let savedProxyWindow

const GMAIL_PROXY_UA =
  'Mozilla/5.0 (Windows NT 5.1; rv:11.0) Gecko Firefox/11.0 (via ggpht.com GoogleImageProxy)'
const LEGACY_EDGE_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/42.0.2311.135 Safari/537.36 Edge/12.246 Mozilla/5.0'

const signup = async (email) =>
  (await request(app).post('/api/auth/register').send({ email, password: 'password123' })).body.token
const auth = (jwt) => (req) => req.set('Authorization', `Bearer ${jwt}`)
const send = (jwt) => auth(jwt)(request(app).post('/api/tracking')).send({ recipient: 'a@x.com', subject: 'Deck' })
const senderView = (jwt, id, body = {}) => auth(jwt)(request(app).post(`/api/tracking/${id}/sender-view`)).send(body)
const pixel = (token, headers = {}) => {
  const req = request(app).get(`/track/${token}.gif`)
  for (const [k, v] of Object.entries(headers)) req.set(k, v)
  return req
}

async function createTracking(jwt, { sentAtOffsetMs = 0 } = {}) {
  const { body } = await send(jwt)
  if (sentAtOffsetMs !== 0) {
    await Tracking.updateOne({ _id: body.trackingId }, { $set: { sentAt: new Date(Date.now() + sentAtOffsetMs) } })
  }
  return body
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_open_classification'))
  app = createApp()
  savedOpenWindow = config.ignoreOpensWithinSeconds
  savedProxyWindow = config.ignoreProxyOpensWithinSeconds
})
afterAll(async () => {
  config.ignoreOpensWithinSeconds = savedOpenWindow
  config.ignoreProxyOpensWithinSeconds = savedProxyWindow
  await disconnectDb()
  await mongod?.stop()
})
beforeEach(async () => {
  config.ignoreOpensWithinSeconds = 5
  config.ignoreProxyOpensWithinSeconds = 5
  await Promise.all([
    Tracking.deleteMany({}),
    OpenEvent.deleteMany({}),
    PixelHitEvent.deleteMany({}),
    mongoose.model('User').deleteMany({}),
  ])
})

describe('classifyPixelHit (unit)', () => {
  const base = {
    now: new Date('2026-01-01T12:00:15.000Z'),
    sentAt: new Date('2026-01-01T12:00:00.000Z'),
    ignoreOpensWithinSeconds: 5,
    ignoreProxyOpensWithinSeconds: 5,
  }

  it('classifies sender view before the early window', () => {
    const r = classifyPixelHit({
      ...base,
      now: new Date('2026-01-01T12:00:02.000Z'),
      senderViewFrom: new Date('2026-01-01T11:59:00.000Z'),
      senderViewUntil: new Date('2026-01-01T12:05:00.000Z'),
    })
    expect(r).toMatchObject({ classification: CLASSIFICATIONS.SENDER_VIEW, countsAsOpen: false })
  })

  it('marks early hits as pending (not discarded)', () => {
    const r = classifyPixelHit({ ...base, now: new Date('2026-01-01T12:00:03.000Z') })
    expect(r.classification).toBe(CLASSIFICATIONS.PENDING)
    expect(r.countsAsOpen).toBe(false)
    expect(r.secondsAfterSend).toBe(3)
  })

  it('marks known scanners as likely_automated', () => {
    expect(looksLikeKnownScanner('Proofpoint ESS')).toBe(true)
    const early = classifyPixelHit({
      ...base,
      now: new Date('2026-01-01T12:00:02.000Z'),
      userAgent: 'Mimecast URL Protection',
    })
    expect(early.classification).toBe(CLASSIFICATIONS.LIKELY_AUTOMATED)
    const late = classifyPixelHit({
      ...base,
      now: new Date('2026-01-01T12:01:00.000Z'),
      userAgent: 'BarracudaLinkProtect',
    })
    expect(late).toMatchObject({ classification: CLASSIFICATIONS.LIKELY_AUTOMATED, countsAsOpen: false })
  })

  it('marks legacy Edge/12 bot UA as likely_automated', () => {
    expect(looksLikeLegacyBotUa(LEGACY_EDGE_UA)).toBe(true)
    const r = classifyPixelHit({
      ...base,
      now: new Date('2026-01-01T12:00:16.000Z'),
      userAgent: LEGACY_EDGE_UA,
    })
    expect(r).toMatchObject({ classification: CLASSIFICATIONS.LIKELY_AUTOMATED, countsAsOpen: false })
  })

  it('treats Gmail proxy inside short quiet window as uncertain (not open)', () => {
    expect(looksLikeImageProxy(GMAIL_PROXY_UA)).toBe(true)
    const r = classifyPixelHit({
      ...base,
      now: new Date('2026-01-01T12:00:03.000Z'),
      userAgent: GMAIL_PROXY_UA,
    })
    expect(r).toMatchObject({ classification: CLASSIFICATIONS.UNCERTAIN, countsAsOpen: false })
  })

  it('promotes Gmail proxy after short quiet window to open_detected (immediate open)', () => {
    const r = classifyPixelHit({
      ...base,
      now: new Date('2026-01-01T12:00:12.000Z'),
      userAgent: GMAIL_PROXY_UA,
    })
    expect(r).toMatchObject({ classification: CLASSIFICATIONS.OPEN_DETECTED, countsAsOpen: true })
  })

  it('promotes post-window non-scanner hits to open_detected', () => {
    const r = classifyPixelHit({ ...base, now: new Date('2026-01-01T12:00:08.000Z') })
    expect(r).toMatchObject({ classification: CLASSIFICATIONS.OPEN_DETECTED, countsAsOpen: true })
  })
})

describe('pixel hit preservation & smart opens', () => {
  it('1–2: recipient hits inside short quiet window are preserved as pending, not counted', async () => {
    const jwt = await signup('early@example.com')
    for (const seconds of [2, 4]) {
      await Promise.all([Tracking.deleteMany({}), OpenEvent.deleteMany({}), PixelHitEvent.deleteMany({})])
      const rec = await createTracking(jwt, { sentAtOffsetMs: -seconds * 1000 })
      await pixel(rec.trackingToken)

      const t = await Tracking.findById(rec.trackingId).lean()
      expect(t.openCount).toBe(0)
      expect(t.status).toBe('sent')
      expect(t.firstOpenedAt).toBeNull()
      expect(t.pixelHitCount).toBe(1)
      expect(await OpenEvent.countDocuments({})).toBe(0)
      const hit = await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()
      expect(hit.classification).toBe(CLASSIFICATIONS.PENDING)
      expect(hit.secondsAfterSend).toBeGreaterThanOrEqual(seconds - 1)
      expect(hit.notificationSent).toBe(false)
    }
  })

  it('4: recipient hit after short quiet window counts as open_detected', async () => {
    const jwt = await signup('late@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -12_000 })
    await pixel(rec.trackingToken)

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(1)
    expect(t.status).toBe('opened')
    expect(t.firstOpenedAt).toBeTruthy()
    expect(t.pixelHitCount).toBe(1)
    expect(await OpenEvent.countDocuments({})).toBe(1)
    const hit = await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()
    expect(hit.classification).toBe(CLASSIFICATIONS.OPEN_DETECTED)
    expect(hit.notificationSent).toBe(true)
  })

  it('5: sender opens their own Sent email — stored as sender_view, no open / no notification path', async () => {
    const jwt = await signup('owner@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -3600_000 })
    expect((await senderView(jwt, rec.trackingId)).status).toBe(204)
    await pixel(rec.trackingToken)

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(0)
    expect(t.status).toBe('sent')
    expect(t.pixelHitCount).toBe(1)
    expect(await OpenEvent.countDocuments({})).toBe(0)
    const hit = await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()
    expect(hit.classification).toBe(CLASSIFICATIONS.SENDER_VIEW)
    expect(hit.notificationSent).toBe(false)
  })

  it('6: known automated scanner request is not counted', async () => {
    const jwt = await signup('scan@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -60_000 })
    await pixel(rec.trackingToken, { 'User-Agent': 'Proofpoint URL Defense' })

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(0)
    expect(t.pixelHitCount).toBe(1)
    expect(await OpenEvent.countDocuments({})).toBe(0)
    expect((await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()).classification).toBe(
      CLASSIFICATIONS.LIKELY_AUTOMATED,
    )
  })

  it('7: multiple repeated pixel hits increment openCount once per qualifying hit', async () => {
    const jwt = await signup('multi@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -60_000 })
    await pixel(rec.trackingToken)
    await pixel(rec.trackingToken)
    await pixel(rec.trackingToken)

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(3)
    expect(t.pixelHitCount).toBe(3)
    expect(t.firstOpenedAt).toBeTruthy()
    const first = t.firstOpenedAt.getTime()
    await pixel(rec.trackingToken)
    const again = await Tracking.findById(rec.trackingId).lean()
    expect(again.firstOpenedAt.getTime()).toBe(first)
    expect(again.openCount).toBe(4)
    expect(await PixelHitEvent.countDocuments({ trackingId: rec.trackingId })).toBe(4)
    expect(await OpenEvent.countDocuments({ trackingId: rec.trackingId })).toBe(4)
  })

  it('8–9: concurrent requests set firstOpenedAt once and do not double-create first-open race on status', async () => {
    const jwt = await signup('race@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -60_000 })
    await Promise.all(Array.from({ length: 8 }, () => pixel(rec.trackingToken)))

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.status).toBe('opened')
    expect(t.firstOpenedAt).toBeTruthy()
    expect(t.openCount).toBe(8)
    expect(t.pixelHitCount).toBe(8)
    expect(await OpenEvent.countDocuments({ trackingId: rec.trackingId })).toBe(8)
    expect(await PixelHitEvent.countDocuments({ trackingId: rec.trackingId, notificationSent: true })).toBe(8)
  })

  it('10: early hit then later qualifying request — early preserved, later counted, pending reclassified', async () => {
    const jwt = await signup('follow@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -3_000 })
    await pixel(rec.trackingToken)

    expect((await Tracking.findById(rec.trackingId).lean()).openCount).toBe(0)
    const early = await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()
    expect(early.classification).toBe(CLASSIFICATIONS.PENDING)

    await Tracking.updateOne({ _id: rec.trackingId }, { $set: { sentAt: new Date(Date.now() - 60_000) } })
    await pixel(rec.trackingToken)

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(1)
    expect(t.pixelHitCount).toBe(2)
    expect(t.firstOpenedAt).toBeTruthy()
    expect(await OpenEvent.countDocuments({})).toBe(1)

    const hits = await PixelHitEvent.find({ trackingId: rec.trackingId }).sort({ occurredAt: 1 }).lean()
    expect(hits).toHaveLength(2)
    expect(hits[0].classification).toBe(CLASSIFICATIONS.UNCERTAIN)
    expect(hits[1].classification).toBe(CLASSIFICATIONS.OPEN_DETECTED)
    expect(hits[1].notificationSent).toBe(true)
  })

  it('11: only one early hit with no later request stays pending (not a verified open)', async () => {
    const jwt = await signup('onlyearly@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -3_000 })
    await pixel(rec.trackingToken)

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(0)
    expect(t.status).toBe('sent')
    expect(t.firstOpenedAt).toBeNull()
    expect(await OpenEvent.countDocuments({})).toBe(0)
    expect((await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()).classification).toBe(
      CLASSIFICATIONS.PENDING,
    )
  })

  it('12a: Gmail proxy inside short quiet window is stored uncertain, not counted', async () => {
    const jwt = await signup('proxy-early@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -3_000 })
    await pixel(rec.trackingToken, { 'User-Agent': GMAIL_PROXY_UA })

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(0)
    expect(t.status).toBe('sent')
    expect(t.pixelHitCount).toBe(1)
    expect(await OpenEvent.countDocuments({})).toBe(0)
    const hit = await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()
    expect(hit.userAgent).toContain('GoogleImageProxy')
    expect(hit.classification).toBe(CLASSIFICATIONS.UNCERTAIN)
    expect(hit.notificationSent).toBe(false)
  })

  it('12b: Gmail proxy soon after quiet window counts (immediate open)', async () => {
    const jwt = await signup('proxy-soon@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -12_000 })
    await pixel(rec.trackingToken, { 'User-Agent': GMAIL_PROXY_UA })

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(1)
    expect(t.pixelHitCount).toBe(1)
    const hit = await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()
    expect(hit.classification).toBe(CLASSIFICATIONS.OPEN_DETECTED)
    expect(hit.notificationSent).toBe(true)
  })

  it('12b2: Gmail proxy late open still counts as open_detected', async () => {
    const jwt = await signup('proxy-late@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -200_000 })
    await pixel(rec.trackingToken, { 'User-Agent': GMAIL_PROXY_UA })

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(1)
    expect(t.pixelHitCount).toBe(1)
    const hit = await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()
    expect(hit.classification).toBe(CLASSIFICATIONS.OPEN_DETECTED)
    expect(hit.notificationSent).toBe(true)
  })

  it('12c: legacy Edge/12 at ~15s is likely_automated (false inbox open case)', async () => {
    const jwt = await signup('edge-bot@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -16_000 })
    await pixel(rec.trackingToken, { 'User-Agent': LEGACY_EDGE_UA })

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(0)
    expect(t.pixelHitCount).toBe(1)
    expect(await OpenEvent.countDocuments({})).toBe(0)
    const hit = await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()
    expect(hit.classification).toBe(CLASSIFICATIONS.LIKELY_AUTOMATED)
    expect(hit.notificationSent).toBe(false)
  })

  it('sender-view pixel is never promoted to open_detected', async () => {
    const jwt = await signup('sv@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -3600_000 })
    await senderView(jwt, rec.trackingId)
    await pixel(rec.trackingToken, { 'User-Agent': 'Mozilla/5.0' })
    await pixel(rec.trackingToken)

    const hits = await PixelHitEvent.find({ trackingId: rec.trackingId }).lean()
    expect(hits.every((h) => h.classification === CLASSIFICATIONS.SENDER_VIEW)).toBe(true)
    expect(hits.every((h) => h.notificationSent === false)).toBe(true)
    expect((await Tracking.findById(rec.trackingId).lean()).openCount).toBe(0)
  })

  it('sender-view heartbeat and closing grace still suppress opens (regression)', async () => {
    const jwt = await signup('grace@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -3600_000 })
    await senderView(jwt, rec.trackingId)
    const first = await Tracking.findById(rec.trackingId).lean()
    await senderView(jwt, rec.trackingId)
    const second = await Tracking.findById(rec.trackingId).lean()
    expect(second.senderViewFrom.getTime()).toBe(first.senderViewFrom.getTime())
    expect(second.senderViewUntil.getTime()).toBeGreaterThan(first.senderViewUntil.getTime())

    await senderView(jwt, rec.trackingId, { closing: true })
    await pixel(rec.trackingToken)
    expect((await Tracking.findById(rec.trackingId).lean()).openCount).toBe(0)
    expect((await PixelHitEvent.findOne({ trackingId: rec.trackingId }).lean()).classification).toBe(
      CLASSIFICATIONS.SENDER_VIEW,
    )
  })

  it('does not expose userAgent or ipHash via tracking APIs', async () => {
    const jwt = await signup('priv@example.com')
    const rec = await createTracking(jwt, { sentAtOffsetMs: -60_000 })
    await pixel(rec.trackingToken, { 'User-Agent': 'SecretAgent/9.9' })

    const events = await auth(jwt)(request(app).get(`/api/tracking/${rec.trackingId}/events`))
    expect(events.status).toBe(200)
    expect(JSON.stringify(events.body)).not.toMatch(/ipHash|userAgent|SecretAgent/i)

    const one = await auth(jwt)(request(app).get(`/api/tracking/${rec.trackingId}`))
    expect(JSON.stringify(one.body)).not.toMatch(/ipHash|userAgent|SecretAgent/i)
  })
})
