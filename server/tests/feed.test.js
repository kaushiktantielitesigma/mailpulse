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
const tick = () => new Promise((r) => setTimeout(r, 8)) // distinct timestamps for ordering / cursors

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_feed'))
  app = createApp()
})
afterAll(async () => {
  await disconnectDb()
  await mongod?.stop()
})
beforeEach(async () => {
  await Promise.all([Tracking.deleteMany({}), OpenEvent.deleteMany({}), mongoose.model('User').deleteMany({})])
})

describe('activity feed and insights', () => {
  it('require authentication', async () => {
    for (const url of ['/api/tracking/feed', '/api/tracking/insights']) {
      expect((await request(app).get(url)).status).toBe(401)
    }
  })

  it('lists one entry per open and per send, newest first; type=opens hides the sends', async () => {
    const jwt = await signup('u@example.com')
    const a = (await send(jwt, 'alice@x.com', 'Plan')).body
    await tick()
    await send(jwt, 'bob@x.com', 'Invoice')
    await tick()
    await open(a)
    await tick()
    await open(a) // a second signal on the same email is a second entry

    const all = (await get(jwt, '/api/tracking/feed')).body
    expect(all.items.map((i) => i.kind)).toEqual(['open', 'open', 'sent', 'sent'])
    expect(all.items[0]).toMatchObject({ recipient: 'alice@x.com', subject: 'Plan', trackingId: a.trackingId })
    expect(all.nextBefore).toBeNull()

    const opens = (await get(jwt, '/api/tracking/feed?type=opens')).body
    expect(opens.items.map((i) => i.kind)).toEqual(['open', 'open'])
    expect(JSON.stringify(all)).not.toMatch(/trackingToken|trackingTokenHash|userId/)
  })

  it('paginates with a time cursor without repeating or skipping entries', async () => {
    const jwt = await signup('u@example.com')
    const recs = []
    for (let i = 0; i < 3; i++) {
      recs.push((await send(jwt, `r${i}@x.com`, `S${i}`)).body)
      await tick()
      await open(recs[i])
      await tick()
    }

    const first = (await get(jwt, '/api/tracking/feed?type=opens&limit=2')).body
    expect(first.items).toHaveLength(2)
    expect(first.nextBefore).toBeTruthy()
    const second = (await get(jwt, `/api/tracking/feed?type=opens&limit=2&before=${encodeURIComponent(first.nextBefore)}`)).body
    expect(second.items).toHaveLength(1)
    const subjects = [...first.items, ...second.items].map((i) => i.subject)
    expect(subjects).toEqual(['S2', 'S1', 'S0'])
  })

  it('rejects bad query values and never shows another user\'s activity', async () => {
    const jwtA = await signup('a@example.com')
    const jwtB = await signup('b@example.com')
    const rec = (await send(jwtA, 'secret@x.com', 'Private')).body
    await open(rec)

    expect((await get(jwtA, '/api/tracking/feed?type=everything')).status).toBe(400)
    expect((await get(jwtA, '/api/tracking/feed?limit=0')).status).toBe(400)
    expect((await get(jwtB, '/api/tracking/feed')).body.items).toHaveLength(0)
    expect((await get(jwtB, '/api/tracking/insights')).body.sent).toHaveLength(0)
  })

  it('insights returns raw timestamps for charts, scoped to the user', async () => {
    const jwt = await signup('u@example.com')
    const a = (await send(jwt, 'a@x.com', 'A')).body
    await send(jwt, 'b@x.com', 'B')
    await tick()
    await open(a)
    await open(a)

    const res = await get(jwt, '/api/tracking/insights')
    expect(res.status).toBe(200)
    expect(res.body.stats).toMatchObject({ total: 2, opened: 1, openRate: 50 })
    expect(res.body.sent).toHaveLength(2)
    expect(res.body.opens).toHaveLength(2)
    expect(res.body.firstOpens).toHaveLength(1)
    expect(new Date(res.body.firstOpens[0].firstOpenedAt) >= new Date(res.body.firstOpens[0].sentAt)).toBe(true)
    expect(JSON.stringify(res.body)).not.toMatch(/trackingToken|trackingTokenHash|userId/)
  })
})
