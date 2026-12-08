import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import Tracking from '../src/models/Tracking.js'
import OpenEvent from '../src/models/OpenEvent.js'
import { hashTrackingToken } from '../src/services/token.service.js'

let mongod
let app

async function signup(email) {
  const res = await request(app).post('/api/auth/register').send({ email, password: 'password123' })
  expect(res.status).toBe(201)
  return res.body.token
}

const createTracking = (token, body = { recipient: 'a@b.com', subject: 'Hello' }) =>
  request(app).post('/api/tracking').set('Authorization', `Bearer ${token}`).send(body)

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_test'))
  app = createApp()
})

afterAll(async () => {
  await disconnectDb()
  await mongod?.stop()
})

beforeEach(async () => {
  await Promise.all([
    Tracking.deleteMany({}),
    OpenEvent.deleteMany({}),
    mongoose.model('User').deleteMany({}),
    mongoose.models.RecipientTracking?.deleteMany?.({}) ?? Promise.resolve(),
    mongoose.models.PixelHitEvent?.deleteMany?.({}) ?? Promise.resolve(),
    mongoose.models.Link?.deleteMany?.({}) ?? Promise.resolve(),
    mongoose.models.ClickEvent?.deleteMany?.({}) ?? Promise.resolve(),
  ])
})

describe('auth', () => {
  it('rejects unauthenticated private endpoints', async () => {
    expect((await request(app).get('/api/tracking')).status).toBe(401)
    expect((await request(app).post('/api/tracking').send({})).status).toBe(401)
    expect((await request(app).get('/api/tracking/507f1f77bcf86cd799439011')).status).toBe(401)
  })

  it('registers, logs in and rejects bad credentials', async () => {
    await signup('u@example.com')
    const ok = await request(app).post('/api/auth/login').send({ email: 'u@example.com', password: 'password123' })
    expect(ok.status).toBe(200)
    expect(ok.body.token).toBeTruthy()
    const bad = await request(app).post('/api/auth/login').send({ email: 'u@example.com', password: 'wrongpass1' })
    expect(bad.status).toBe(401)
    const dup = await request(app).post('/api/auth/register').send({ email: 'u@example.com', password: 'password123' })
    expect(dup.status).toBe(409)
  })

  it('validates input', async () => {
    const res = await request(app).post('/api/auth/register').send({ email: 'nope', password: '1' })
    expect(res.status).toBe(400)
  })
})

describe('POST /api/tracking', () => {
  it('returns a unique token and stores only its hash', async () => {
    const jwt = await signup('u@example.com')
    const a = await createTracking(jwt)
    const b = await createTracking(jwt)
    expect(a.status).toBe(201)
    expect(a.body.status).toBe('sent')
    expect(a.body.trackingToken).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(a.body.trackingToken).not.toBe(b.body.trackingToken)
    expect(a.body.pixelUrl).toBe(`https://api.example.test/track/${a.body.trackingToken}.gif`)

    const doc = await Tracking.findById(a.body.trackingId).lean()
    expect(doc.trackingTokenHash).toBe(hashTrackingToken(a.body.trackingToken))
    expect(JSON.stringify(doc)).not.toContain(a.body.trackingToken)
  })

  it('ignores a client supplied userId', async () => {
    const jwtA = await signup('a@example.com')
    const jwtB = await signup('b@example.com')
    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${jwtB}`)
    const res = await createTracking(jwtA, { recipient: 'x@y.com', subject: 's', userId: me.body.user.id })
    const doc = await Tracking.findById(res.body.trackingId).lean()
    expect(String(doc.userId)).not.toBe(me.body.user.id)
  })
})

describe('GET /track/:token.gif', () => {
  const GIF_MAGIC = 'GIF89a'

  it('returns a transparent gif for an unknown/garbage token and exposes nothing', async () => {
    for (const t of ['x'.repeat(43), 'short', 'bad!token!bad!token!bad!token!bad!']) {
      const res = await request(app).get(`/track/${t}.gif`).buffer(true).parse((r, cb) => {
        const chunks = []
        r.on('data', (c) => chunks.push(c))
        r.on('end', () => cb(null, Buffer.concat(chunks)))
      })
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toBe('image/gif')
      expect(res.headers['cache-control']).toContain('no-store')
      expect(res.body.subarray(0, 6).toString()).toBe(GIF_MAGIC)
    }
    expect(await OpenEvent.countDocuments()).toBe(0)
  })

  it('opens only the matching record, sets firstOpenedAt once, no duplicate rows', async () => {
    const jwt = await signup('u@example.com')
    const a = (await createTracking(jwt, { recipient: 'a@x.com', subject: 'A' })).body
    const b = (await createTracking(jwt, { recipient: 'b@x.com', subject: 'B' })).body

    expect((await request(app).get(`/track/${a.trackingToken}.gif`)).status).toBe(200)
    const first = (await Tracking.findById(a.trackingId)).firstOpenedAt
    expect(first).toBeTruthy()
    await new Promise((r) => setTimeout(r, 20))
    await request(app).get(`/track/${a.trackingToken}.gif`)
    await request(app).get(`/track/${a.trackingToken}.gif`)

    const docA = await Tracking.findById(a.trackingId)
    const docB = await Tracking.findById(b.trackingId)
    expect(docA.status).toBe('opened')
    expect(docA.firstOpenedAt.getTime()).toBe(first.getTime())
    expect(docA.openCount).toBe(3)
    expect(docB.status).toBe('sent')
    expect(docB.firstOpenedAt).toBeNull()
    expect(await OpenEvent.countDocuments({ trackingId: docA._id })).toBe(3)

    const list = await request(app).get('/api/tracking').set('Authorization', `Bearer ${jwt}`)
    expect(list.body.items).toHaveLength(2) // still one row per email
  })

  it('does not expose recipient or subject in the response', async () => {
    const jwt = await signup('u@example.com')
    const a = (await createTracking(jwt, { recipient: 'secret@x.com', subject: 'TopSecret' })).body
    const res = await request(app).get(`/track/${a.trackingToken}.gif`)
    expect(JSON.stringify(res.headers)).not.toContain('secret@x.com')
    expect(res.text ?? '').not.toContain('TopSecret')
  })
})

describe('ownership & listing', () => {
  it('user A cannot access user B records', async () => {
    const jwtA = await signup('a@example.com')
    const jwtB = await signup('b@example.com')
    const rec = (await createTracking(jwtB)).body

    const list = await request(app).get('/api/tracking').set('Authorization', `Bearer ${jwtA}`)
    expect(list.body.items).toHaveLength(0)
    const one = await request(app).get(`/api/tracking/${rec.trackingId}`).set('Authorization', `Bearer ${jwtA}`)
    expect(one.status).toBe(404)
    const del = await request(app).delete(`/api/tracking/${rec.trackingId}`).set('Authorization', `Bearer ${jwtA}`)
    expect(del.status).toBe(404)
    expect(await Tracking.countDocuments()).toBe(1)
  })

  it('never returns token or hash, and paginates', async () => {
    const jwt = await signup('u@example.com')
    for (let i = 0; i < 5; i++) await createTracking(jwt, { recipient: `r${i}@x.com`, subject: `S${i}` })

    const res = await request(app).get('/api/tracking?page=2&limit=2').set('Authorization', `Bearer ${jwt}`)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ page: 2, limit: 2, total: 5, totalPages: 3 })
    expect(res.body.items).toHaveLength(2)
    const raw = JSON.stringify(res.body)
    expect(raw).not.toContain('trackingToken')
    expect(raw).not.toContain('trackingTokenHash')
    expect(raw).not.toContain('userId')

    const bad = await request(app).get('/api/tracking?limit=1000').set('Authorization', `Bearer ${jwt}`)
    expect(bad.status).toBe(400)
  })

  it('returns 404 for malformed ids', async () => {
    const jwt = await signup('u@example.com')
    const res = await request(app).get('/api/tracking/not-an-id').set('Authorization', `Bearer ${jwt}`)
    expect(res.status).toBe(404)
  })
})
