import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import Tracking from '../src/models/Tracking.js'
import OpenEvent from '../src/models/OpenEvent.js'
import Link from '../src/models/Link.js'
import ClickEvent from '../src/models/ClickEvent.js'
import { config } from '../src/config/env.js'

let mongod
let app

async function signup(email) {
  const res = await request(app).post('/api/auth/register').send({ email, password: 'password123' })
  return res.body.token
}
const send = (jwt, body) => request(app).post('/api/tracking').set('Authorization', `Bearer ${jwt}`).send(body)
const get = (jwt, url) => request(app).get(url).set('Authorization', `Bearer ${jwt}`)
const pathOf = (trackedUrl) => new URL(trackedUrl).pathname
const tick = () => new Promise((r) => setTimeout(r, 8))

let savedClickWindow
beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_links'))
  app = createApp()
  savedClickWindow = config.ignoreClicksWithinSeconds
})
afterAll(async () => {
  config.ignoreClicksWithinSeconds = savedClickWindow
  await disconnectDb()
  await mongod?.stop()
})
beforeEach(async () => {
  // Fixtures click right after sending; only the ignore-window test turns the window back on.
  config.ignoreClicksWithinSeconds = 0
  await Promise.all([
    Tracking.deleteMany({}),
    OpenEvent.deleteMany({}),
    Link.deleteMany({}),
    ClickEvent.deleteMany({}),
    mongoose.model('User').deleteMany({}),
  ])
})

describe('creating tracked links', () => {
  it('only tracks http(s) links, de-duplicates, and never stores the raw token', async () => {
    const jwt = await signup('u@example.com')
    const res = await send(jwt, {
      recipient: 'a@x.com',
      subject: 'Deck',
      links: [
        { url: 'https://example.com/deck', label: 'Deck' },
        { url: 'https://example.com/deck', label: 'again' }, // duplicate
        { url: 'http://example.org/a?b=1#c' },
        { url: 'javascript:alert(1)' },
        { url: 'data:text/html;base64,AAAA' },
        { url: 'mailto:someone@x.com' },
        { url: '/relative/path' },
        { url: 'https://user:pass@example.com/secret' },
        { url: `${config.apiBaseUrl}/track/loop` }, // our own host
      ],
    })
    expect(res.status).toBe(201)
    expect(res.body.linkUrls).toHaveLength(2)
    expect(res.body.linkUrls.map((l) => l.url)).toEqual(['https://example.com/deck', 'http://example.org/a?b=1#c'])
    for (const l of res.body.linkUrls) expect(l.trackedUrl.startsWith(`${config.apiBaseUrl}/l/`)).toBe(true)

    const stored = await Link.find({}).lean()
    expect(stored).toHaveLength(2)
    const rawTokens = res.body.linkUrls.map((l) => l.trackedUrl.split('/l/')[1])
    for (const t of rawTokens) expect(JSON.stringify(stored)).not.toContain(t)
  })

  it('works without links and rejects absurd input', async () => {
    const jwt = await signup('u@example.com')
    const plain = await send(jwt, { recipient: 'a@x.com', subject: 'Hi' })
    expect(plain.status).toBe(201)
    expect(plain.body.linkUrls).toEqual([])
    const tooMany = await send(jwt, { links: Array.from({ length: 31 }, (_, i) => ({ url: `https://e.com/${i}` })) })
    expect(tooMany.status).toBe(400)
  })
})

describe('GET /l/:token', () => {
  it('redirects to the stored URL, counts the click and marks the email opened without a fake open signal', async () => {
    const jwt = await signup('u@example.com')
    const rec = (await send(jwt, { recipient: 'a@x.com', subject: 'Invoice', links: [{ url: 'https://example.com/pay?id=7', label: 'Pay' }] })).body

    const res = await request(app).get(pathOf(rec.linkUrls[0].trackedUrl))
    expect(res.status).toBe(302)
    expect(res.headers.location).toBe('https://example.com/pay?id=7')
    expect(res.headers['cache-control']).toMatch(/no-store/)

    const t = (await get(jwt, `/api/tracking/${rec.trackingId}`)).body
    expect(t).toMatchObject({ clickCount: 1, openCount: 0, status: 'opened' })
    expect(t.firstOpenedAt).toBeTruthy()
    expect(t.firstClickedAt).toBeTruthy()
    expect(await OpenEvent.countDocuments({})).toBe(0)

    const links = (await get(jwt, `/api/tracking/${rec.trackingId}/links`)).body.links
    expect(links).toHaveLength(1)
    expect(links[0]).toMatchObject({ url: 'https://example.com/pay?id=7', label: 'Pay', clickCount: 1 })
    expect(JSON.stringify(links)).not.toMatch(/tokenHash|userId/)
  })

  it('ignores a rapid duplicate hit but counts a later click', async () => {
    const jwt = await signup('u@example.com')
    const rec = (await send(jwt, { recipient: 'a@x.com', links: [{ url: 'https://example.com/' }] })).body
    const path = pathOf(rec.linkUrls[0].trackedUrl)
    await request(app).get(path)
    await request(app).get(path) // inside the duplicate window
    expect((await Tracking.findById(rec.trackingId)).clickCount).toBe(1)

    await Link.updateMany({}, { $set: { lastClickedAt: new Date(Date.now() - 60_000) } })
    await request(app).get(path)
    expect((await Tracking.findById(rec.trackingId)).clickCount).toBe(2)
  })

  it('never leaks anything for unknown or malformed tokens, and never takes a destination from the request', async () => {
    const bad = await request(app).get('/l/not-a-real-token-but-long-enough-to-pass-format-1234567890')
    expect(bad.status).toBe(404)
    expect(bad.headers.location).toBeUndefined()
    expect((await request(app).get('/l/short')).status).toBe(404)
    const redirectAttempt = await request(app).get('/l/not-a-real-token-but-long-enough-to-pass-format-1234567890?url=https://evil.example')
    expect(redirectAttempt.status).toBe(404)
    expect(redirectAttempt.headers.location).toBeUndefined()
  })

  it('does not count clicks that arrive inside the ignore window after sending', async () => {
    const jwt = await signup('u@example.com')
    const rec = (await send(jwt, { recipient: 'a@x.com', links: [{ url: 'https://example.com/' }] })).body
    await Tracking.updateOne({ _id: rec.trackingId }, { $set: { sentAt: new Date(Date.now() + 3600_000) } })
    const prev = config.ignoreClicksWithinSeconds
    config.ignoreClicksWithinSeconds = 5
    try {
      const res = await request(app).get(pathOf(rec.linkUrls[0].trackedUrl))
      expect(res.status).toBe(302) // the recipient still gets to the page
    } finally {
      config.ignoreClicksWithinSeconds = prev
    }
    expect((await Tracking.findById(rec.trackingId)).clickCount).toBe(0)
  })
})

describe('clicks in lists, feed, insights and ownership', () => {
  it('shows clicks in the feed, the clicked filter, stats and insights', async () => {
    const jwt = await signup('u@example.com')
    const a = (await send(jwt, { recipient: 'alice@x.com', subject: 'Deck', links: [{ url: 'https://example.com/deck' }] })).body
    await send(jwt, { recipient: 'bob@x.com', subject: 'Plain' })
    await tick()
    await request(app).get(`/track/${a.trackingToken}.gif`)
    await tick()
    await request(app).get(pathOf(a.linkUrls[0].trackedUrl))

    const all = (await get(jwt, '/api/tracking/feed')).body.items
    expect(all.map((i) => i.kind)).toEqual(['click', 'open', 'sent', 'sent'])
    expect(all[0]).toMatchObject({ kind: 'click', recipient: 'alice@x.com', url: 'https://example.com/deck' })
    expect((await get(jwt, '/api/tracking/feed?type=clicks')).body.items.map((i) => i.kind)).toEqual(['click'])
    expect((await get(jwt, '/api/tracking/feed?type=opens')).body.items.map((i) => i.kind)).toEqual(['open'])

    const clicked = (await get(jwt, '/api/tracking?status=clicked')).body
    expect(clicked.total).toBe(1)
    expect(clicked.items[0]).toMatchObject({ recipient: 'alice@x.com', clickCount: 1 })

    const ins = (await get(jwt, '/api/tracking/insights')).body
    expect(ins.stats).toMatchObject({ clicked: 1, totalClicks: 1, clickRate: 100 })
    expect(ins.clicks).toHaveLength(1)
    expect(ins.topLinks).toEqual([{ url: 'https://example.com/deck', clicks: 1 }])
    expect(JSON.stringify(ins)).not.toMatch(/tokenHash|trackingToken|userId/)

    const events = (await get(jwt, `/api/tracking/${a.trackingId}/events`)).body
    expect(events.clicks).toHaveLength(1)
    expect(events.clicks[0].url).toBe('https://example.com/deck')
  })

  it('isolates users, and deleting an email removes its links and clicks', async () => {
    const jwtA = await signup('a@example.com')
    const jwtB = await signup('b@example.com')
    const rec = (await send(jwtA, { recipient: 'x@x.com', links: [{ url: 'https://example.com/' }] })).body
    await request(app).get(pathOf(rec.linkUrls[0].trackedUrl))

    expect((await get(jwtB, `/api/tracking/${rec.trackingId}/links`)).status).toBe(404)
    expect((await get(jwtB, '/api/tracking/feed?type=clicks')).body.items).toHaveLength(0)
    expect((await get(jwtB, '/api/tracking/insights')).body.clicks).toHaveLength(0)
    expect((await get(jwtA, '/api/tracking/feed?type=clicks')).body.items).toHaveLength(1)

    const del = await request(app).delete(`/api/tracking/${rec.trackingId}`).set('Authorization', `Bearer ${jwtA}`)
    expect(del.status).toBe(204)
    expect(await Link.countDocuments({})).toBe(0)
    expect(await ClickEvent.countDocuments({})).toBe(0)
  })
})
