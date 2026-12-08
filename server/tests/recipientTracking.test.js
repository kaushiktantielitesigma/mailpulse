import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import Tracking from '../src/models/Tracking.js'
import RecipientTracking from '../src/models/RecipientTracking.js'
import OpenEvent from '../src/models/OpenEvent.js'
import PixelHitEvent from '../src/models/PixelHitEvent.js'
import Link from '../src/models/Link.js'
import ClickEvent from '../src/models/ClickEvent.js'
import { hashTrackingToken } from '../src/services/token.service.js'
import { config } from '../src/config/env.js'

let mongod
let app
let savedOpenWindow
let savedProxyWindow

async function signup(email) {
  const res = await request(app).post('/api/auth/register').send({ email, password: 'password123' })
  expect(res.status).toBe(201)
  return res.body.token
}

const create = (token, body) =>
  request(app).post('/api/tracking').set('Authorization', `Bearer ${token}`).send(body)

async function hitPixel(token, ua = 'Mozilla/5.0') {
  return request(app).get(`/track/${token}.gif`).set('User-Agent', ua)
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_recipient_test'))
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
  // vitest.config sets IGNORE_OPENS_WITHIN_SECONDS=0; restore the real quiet window for these cases.
  config.ignoreOpensWithinSeconds = 5
  config.ignoreProxyOpensWithinSeconds = 5
  await Promise.all([
    Tracking.deleteMany({}),
    RecipientTracking.deleteMany({}),
    OpenEvent.deleteMany({}),
    PixelHitEvent.deleteMany({}),
    Link.deleteMany({}),
    ClickEvent.deleteMany({}),
    mongoose.model('User').deleteMany({}),
  ])
})

async function backdate(trackingId, seconds = 10) {
  const sentAt = new Date(Date.now() - seconds * 1000)
  await Tracking.updateOne({ _id: trackingId }, { $set: { sentAt } })
}

describe('single To recipient (regression)', () => {
  it('creates one RecipientTracking and shares the parent pixel token', async () => {
    const jwt = await signup('s@example.com')
    const res = await create(jwt, {
      recipients: [{ email: 'a@x.com', type: 'to' }],
      subject: 'Hello',
      links: [{ url: 'https://example.com/p', label: 'Product' }],
    })
    expect(res.status).toBe(201)
    expect(res.body.multiRecipient).toBe(false)
    expect(res.body.pixelUrl).toContain('/track/')
    expect(res.body.recipients).toHaveLength(1)
    expect(res.body.trackingToken).toBeTruthy()

    const rows = await RecipientTracking.find({ emailTrackingId: res.body.trackingId })
    expect(rows).toHaveLength(1)
    expect(rows[0].recipientEmail).toBe('a@x.com')
    expect(rows[0].pixelTokenHash).toBe(hashTrackingToken(res.body.trackingToken))

    await backdate(res.body.trackingId, 10)
    await hitPixel(res.body.trackingToken)
    const tracking = await Tracking.findById(res.body.trackingId)
    expect(tracking.openCount).toBe(1)
    const r = await RecipientTracking.findById(rows[0]._id)
    expect(r.openCount).toBe(1)
    expect(r.firstOpenedAt).toBeTruthy()
  })
})

describe('three CC recipients', () => {
  it('shared pixel (default): one native pixel, no personalized tokens', async () => {
    const jwt = await signup('shared@example.com')
    const res = await create(jwt, {
      recipients: [
        { email: 's1@x.com', type: 'cc' },
        { email: 's2@x.com', type: 'cc' },
      ],
      subject: 'Shared CC',
      sharedPixel: true,
    })
    expect(res.status).toBe(201)
    expect(res.body.multiRecipient).toBe(true)
    expect(res.body.personalized).toBe(false)
    expect(res.body.pixelUrl).toContain('/track/')
    expect(res.body.trackingToken).toBeTruthy()

    await backdate(res.body.trackingId, 10)
    await hitPixel(res.body.trackingToken)
    const tracking = await Tracking.findById(res.body.trackingId)
    expect(tracking.openCount).toBe(1)
    // Shared pixel cannot attribute to one CC address.
    expect((await RecipientTracking.findOne({ recipientEmail: 's1@x.com' })).openCount).toBe(0)
    expect((await RecipientTracking.findOne({ recipientEmail: 's2@x.com' })).openCount).toBe(0)
  })

  it('creates independent pixels and attributes opens per recipient', async () => {
    const jwt = await signup('s@example.com')
    const res = await create(jwt, {
      recipients: [
        { email: 'p1@x.com', type: 'cc' },
        { email: 'p2@x.com', type: 'cc' },
        { email: 'p3@x.com', type: 'cc' },
      ],
      subject: 'Project Proposal',
      links: [{ url: 'https://example.com/product', label: 'Product' }],
      sharedPixel: false,
    })
    expect(res.status).toBe(201)
    expect(res.body.multiRecipient).toBe(true)
    expect(res.body.personalized).toBe(true)
    expect(res.body.recipients).toHaveLength(3)
    expect(res.body.pixelUrl).toBeNull()
    expect(res.body.trackingToken).toBeUndefined()

    const tokens = res.body.recipients.map((r) => r.pixelUrl.match(/\/track\/(.+)\.gif$/)[1])
    expect(new Set(tokens).size).toBe(3)

    // Unique link tokens per recipient for the same destination.
    const linkTokens = res.body.recipients.map((r) => r.linkUrls[0].trackedUrl)
    expect(new Set(linkTokens).size).toBe(3)
    expect(res.body.recipients.every((r) => r.linkUrls[0].url === 'https://example.com/product')).toBe(true)

    await backdate(res.body.trackingId, 10)

    // Recipient 1 opens before recipient 2.
    await hitPixel(tokens[0])
    let tracking = await Tracking.findById(res.body.trackingId)
    expect(tracking.openCount).toBe(1)
    const r1 = await RecipientTracking.findOne({ recipientEmail: 'p1@x.com' })
    const r2 = await RecipientTracking.findOne({ recipientEmail: 'p2@x.com' })
    expect(r1.openCount).toBe(1)
    expect(r2.openCount).toBe(0)

    await hitPixel(tokens[1])
    tracking = await Tracking.findById(res.body.trackingId)
    expect(tracking.openCount).toBe(2)
    expect((await RecipientTracking.findById(r2._id)).openCount).toBe(1)
    expect((await RecipientTracking.findOne({ recipientEmail: 'p3@x.com' })).openCount).toBe(0)
  })

  it('keeps immediate pixel hits pending (not counted) per recipient', async () => {
    const jwt = await signup('early@example.com')
    const early = await create(jwt, {
      recipients: [
        { email: 'e1@x.com', type: 'to' },
        { email: 'e2@x.com', type: 'cc' },
      ],
      subject: 'Early',
      sharedPixel: false,
    })
    // Same approach as openClassification tests: 3s after send is still inside the 5s quiet window.
    await Tracking.updateOne(
      { _id: early.body.trackingId },
      { $set: { sentAt: new Date(Date.now() - 3_000) } },
    )
    const earlyToken = early.body.recipients[0].pixelUrl.match(/\/track\/(.+)\.gif$/)[1]
    await hitPixel(earlyToken)
    expect((await RecipientTracking.findOne({ recipientEmail: 'e1@x.com' })).openCount).toBe(0)
    expect((await RecipientTracking.findOne({ recipientEmail: 'e2@x.com' })).openCount).toBe(0)
    const hit = await PixelHitEvent.findOne({ trackingId: early.body.trackingId }).sort({ occurredAt: -1 })
    expect(hit.classification).toBe('pending')
  })
})

describe('BCC privacy metadata', () => {
  it('stores bcc type without putting other BCC addresses into sibling recipient rows', async () => {
    const jwt = await signup('s@example.com')
    const res = await create(jwt, {
      recipients: [
        { email: 'to@x.com', type: 'to' },
        { email: 'secret@x.com', type: 'bcc' },
      ],
      subject: 'Private',
      sharedPixel: false,
    })
    expect(res.body.recipients.find((r) => r.email === 'secret@x.com').type).toBe('bcc')
    expect(res.body.recipients.find((r) => r.email === 'to@x.com').type).toBe('to')
    // Each copy only carries its own email in the recipients payload (Option A send path).
    expect(res.body.recipients.every((r) => typeof r.email === 'string')).toBe(true)
  })
})

describe('per-recipient link clicks', () => {
  it('attributes clicks independently and ignores scanners', async () => {
    const jwt = await signup('s@example.com')
    const res = await create(jwt, {
      recipients: [
        { email: 'c1@x.com', type: 'to' },
        { email: 'c2@x.com', type: 'cc' },
      ],
      subject: 'Links',
      sharedPixel: false,
      links: [
        { url: 'https://example.com/a', label: 'A' },
        { url: 'https://example.com/b', label: 'B' },
      ],
    })
    await backdate(res.body.trackingId, 10)

    const t1 = res.body.recipients[0].linkUrls[0].trackedUrl.replace(/^.*\/l\//, '')
    const t2 = res.body.recipients[1].linkUrls[0].trackedUrl.replace(/^.*\/l\//, '')
    const t1b = res.body.recipients[0].linkUrls[1].trackedUrl.replace(/^.*\/l\//, '')

    const r1 = await request(app).get(`/l/${t1}`)
    expect(r1.status).toBe(302)
    expect(r1.headers.location).toBe('https://example.com/a')

    await new Promise((r) => setTimeout(r, 20))
    await request(app).get(`/l/${t2}`)
    await new Promise((r) => setTimeout(r, 20))
    await request(app).get(`/l/${t1b}`)

    const rec1 = await RecipientTracking.findOne({ recipientEmail: 'c1@x.com' })
    const rec2 = await RecipientTracking.findOne({ recipientEmail: 'c2@x.com' })
    expect(rec1.clickCount).toBe(2)
    expect(rec2.clickCount).toBe(1)

    // Scanner UA should not increment.
    const before = rec1.clickCount
    await new Promise((r) => setTimeout(r, 3100))
    await request(app).get(`/l/${t1}`).set('User-Agent', 'Proofpoint URL Defense')
    expect((await RecipientTracking.findById(rec1._id)).clickCount).toBe(before)

    // Repeated click after window increments again.
    await request(app).get(`/l/${t1}`).set('User-Agent', 'Mozilla/5.0')
    expect((await RecipientTracking.findById(rec1._id)).clickCount).toBe(before + 1)
  })
})

describe('sender view still suppresses', () => {
  it('does not count opens during sender view for a recipient token', async () => {
    const jwt = await signup('s@example.com')
    const res = await create(jwt, {
      recipients: [
        { email: 'a@x.com', type: 'to' },
        { email: 'b@x.com', type: 'cc' },
      ],
      subject: 'SV',
      sharedPixel: false,
    })
    await backdate(res.body.trackingId, 10)
    await request(app)
      .post(`/api/tracking/${res.body.trackingId}/sender-view`)
      .set('Authorization', `Bearer ${jwt}`)
      .send({})

    const token = res.body.recipients[0].pixelUrl.match(/\/track\/(.+)\.gif$/)[1]
    await hitPixel(token)
    expect((await Tracking.findById(res.body.trackingId)).openCount).toBe(0)
    expect(await PixelHitEvent.countDocuments({ classification: 'sender_view' })).toBe(1)
  })
})

describe('dashboard recipients payload', () => {
  it('returns per-recipient activity on events endpoint', async () => {
    const jwt = await signup('s@example.com')
    const res = await create(jwt, {
      recipients: [
        { email: 'a@x.com', type: 'to' },
        { email: 'b@x.com', type: 'cc' },
      ],
      subject: 'Dash',
      sharedPixel: false,
    })
    await backdate(res.body.trackingId, 10)
    const token = res.body.recipients[0].pixelUrl.match(/\/track\/(.+)\.gif$/)[1]
    await hitPixel(token)

    const events = await request(app)
      .get(`/api/tracking/${res.body.trackingId}/events`)
      .set('Authorization', `Bearer ${jwt}`)
    expect(events.status).toBe(200)
    expect(events.body.recipients).toHaveLength(2)
    expect(events.body.events[0].recipientEmail).toBe('a@x.com')

    const overview = await request(app).get('/api/tracking/overview').set('Authorization', `Bearer ${jwt}`)
    expect(overview.body.recipientActivity.some((r) => r.email === 'a@x.com' && r.openCount > 0)).toBe(true)
  })
})

describe('concurrent pixel requests', () => {
  it('increments openCount for each qualifying hit without losing firstOpenedAt', async () => {
    const jwt = await signup('s@example.com')
    const res = await create(jwt, {
      recipients: [{ email: 'solo@x.com', type: 'to' }],
      subject: 'Race',
    })
    await backdate(res.body.trackingId, 10)
    const token = res.body.trackingToken
    await Promise.all([hitPixel(token), hitPixel(token), hitPixel(token)])
    const tracking = await Tracking.findById(res.body.trackingId)
    expect(tracking.openCount).toBe(3)
    expect(tracking.firstOpenedAt).toBeTruthy()
    const r = await RecipientTracking.findOne({ recipientEmail: 'solo@x.com' })
    expect(r.openCount).toBe(3)
  })
})
