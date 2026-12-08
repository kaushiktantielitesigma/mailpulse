import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import Tracking from '../src/models/Tracking.js'
import OpenEvent from '../src/models/OpenEvent.js'

let mongod
let app

async function signup(email) {
  const res = await request(app).post('/api/auth/register').send({ email, password: 'password123' })
  return res.body.token
}
const send = (jwt, recipient, subject) =>
  request(app).post('/api/tracking').set('Authorization', `Bearer ${jwt}`).send({ recipient, subject })
const get = (jwt, url) => request(app).get(url).set('Authorization', `Bearer ${jwt}`)
const open = (rec) => request(app).get(`/track/${rec.trackingToken}.gif`)

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_insights'))
  app = createApp()
})
afterAll(async () => {
  await disconnectDb()
  await mongod?.stop()
})
beforeEach(async () => {
  await Promise.all([Tracking.deleteMany({}), OpenEvent.deleteMany({}), mongoose.model('User').deleteMany({})])
})

describe('private insight endpoints', () => {
  it('require authentication', async () => {
    for (const url of ['/api/tracking/stats', '/api/tracking/activity', '/api/tracking/overview', '/api/tracking/contacts']) {
      expect((await request(app).get(url)).status).toBe(401)
    }
  })
})

describe('search, stats, activity, timeline', () => {
  it('searches recipient/subject (regex-safe) and sorts by last opened', async () => {
    const jwt = await signup('u@example.com')
    const a = (await send(jwt, 'alice@x.com', 'Project plan')).body
    await send(jwt, 'bob@x.com', 'Invoice (urgent)')
    await open(a)

    const bySubject = await get(jwt, '/api/tracking?q=invoice')
    expect(bySubject.body.items.map((i) => i.recipient)).toEqual(['bob@x.com'])
    const byRecipient = await get(jwt, '/api/tracking?q=ALICE')
    expect(byRecipient.body.total).toBe(1)
    // regex metacharacters must be treated literally and must not crash
    expect((await get(jwt, '/api/tracking?q=(urgent')).status).toBe(200)
    expect((await get(jwt, '/api/tracking?q=.*')).body.total).toBe(0)

    const sorted = await get(jwt, '/api/tracking?sort=lastOpenedAt')
    expect(sorted.body.items[0].recipient).toBe('alice@x.com')
    expect(sorted.body.items[0].lastOpenedAt).toBeTruthy()
  })

  it('computes stats and the activity feed (only opened emails)', async () => {
    const jwt = await signup('u@example.com')
    const a = (await send(jwt, 'a@x.com', 'A')).body
    await send(jwt, 'b@x.com', 'B')
    await open(a)
    await open(a)

    const stats = (await get(jwt, '/api/tracking/stats')).body
    expect(stats).toMatchObject({ total: 2, opened: 1, unopened: 1, openRate: 50, totalOpens: 2, openedLast24h: 1 })

    const activity = (await get(jwt, '/api/tracking/activity')).body.items
    expect(activity).toHaveLength(1)
    expect(activity[0]).toMatchObject({ subject: 'A', openCount: 2, status: 'opened' })

    const overview = (await get(jwt, '/api/tracking/overview')).body
    expect(overview.stats.total).toBe(2)
    expect(overview.recent).toHaveLength(2)
    expect(JSON.stringify(overview)).not.toMatch(/trackingToken|userId/)
  })

  it('returns the open timeline, owner only', async () => {
    const jwtA = await signup('a@example.com')
    const jwtB = await signup('b@example.com')
    const rec = (await send(jwtA, 'x@x.com', 'S')).body
    await open(rec)
    await open(rec)

    const ok = await get(jwtA, `/api/tracking/${rec.trackingId}/events`)
    expect(ok.status).toBe(200)
    expect(ok.body.events).toHaveLength(2)
    expect(ok.body).not.toHaveProperty('userAgent')
    expect(JSON.stringify(ok.body)).not.toMatch(/"userAgent"|"ipHash"/)
    expect((await get(jwtB, `/api/tracking/${rec.trackingId}/events`)).status).toBe(404)
    expect((await get(jwtA, '/api/tracking/nope/events')).status).toBe(404)
  })

  it('stats are scoped per user', async () => {
    const jwtA = await signup('a@example.com')
    const jwtB = await signup('b@example.com')
    await send(jwtA, 'x@x.com', 'S')
    expect((await get(jwtB, '/api/tracking/stats')).body.total).toBe(0)
  })
})

describe('contacts (CRM view)', () => {
  it('aggregates by recipient and only attributes opens for single-recipient emails', async () => {
    const jwt = await signup('u@example.com')
    const e1 = (await send(jwt, 'Alice@x.com', 'One')).body
    await send(jwt, 'alice@x.com', 'Two')
    const group = (await send(jwt, 'bob@x.com, carol@x.com', 'Group')).body
    await open(e1) // single recipient -> counts for alice
    await open(group) // multi recipient -> cannot say who opened

    const res = await get(jwt, '/api/tracking/contacts')
    expect(res.status).toBe(200)
    const by = Object.fromEntries(res.body.items.map((c) => [c.email, c]))
    expect(by['alice@x.com']).toMatchObject({ emailsSent: 2, emailsOpened: 1 })
    expect(by['alice@x.com'].lastOpenedAt).toBeTruthy()
    expect(by['bob@x.com']).toMatchObject({ emailsSent: 1, emailsOpened: 0, lastOpenedAt: null })
    expect(by['carol@x.com'].emailsOpened).toBe(0)
    expect(res.body.total).toBe(3)

    const opened = await get(jwt, '/api/tracking/contacts?filter=opened')
    expect(opened.body.items.map((c) => c.email)).toEqual(['alice@x.com'])
    const found = await get(jwt, '/api/tracking/contacts?q=CAROL')
    expect(found.body.items.map((c) => c.email)).toEqual(['carol@x.com'])
  })

  it('never leaks contacts across users', async () => {
    const jwtA = await signup('a@example.com')
    const jwtB = await signup('b@example.com')
    await send(jwtA, 'secret@x.com', 'S')
    expect((await get(jwtB, '/api/tracking/contacts')).body.items).toHaveLength(0)
  })
})
