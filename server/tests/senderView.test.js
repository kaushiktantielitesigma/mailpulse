import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import Tracking from '../src/models/Tracking.js'
import OpenEvent from '../src/models/OpenEvent.js'
import { config } from '../src/config/env.js'

let mongod
let app
let savedOpenWindow

const signup = async (email) => (await request(app).post('/api/auth/register').send({ email, password: 'password123' })).body.token
const auth = (jwt) => (req) => req.set('Authorization', `Bearer ${jwt}`)
const senderView = (jwt, id, body = {}) => auth(jwt)(request(app).post(`/api/tracking/${id}/sender-view`)).send(body)
const send = (jwt) => auth(jwt)(request(app).post('/api/tracking')).send({ recipient: 'a@x.com', subject: 'Deck' })
const pixel = (token) => request(app).get(`/track/${token}.gif`)

// A sent email from an hour ago, so the 60 s "just sent" window is not what we are testing.
async function sentEmail(jwt) {
  const { body } = await send(jwt)
  await Tracking.updateOne({ _id: body.trackingId }, { $set: { sentAt: new Date(Date.now() - 3600_000) } })
  return body
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_sender_view'))
  app = createApp()
  savedOpenWindow = config.ignoreOpensWithinSeconds
})
afterAll(async () => {
  config.ignoreOpensWithinSeconds = savedOpenWindow
  await disconnectDb()
  await mongod?.stop()
})
beforeEach(async () => {
  config.ignoreOpensWithinSeconds = 60
  await Promise.all([Tracking.deleteMany({}), OpenEvent.deleteMany({}), mongoose.model('User').deleteMany({})])
})

describe('sender reading their own sent email', () => {
  it('pixel loads while the sender reads the email are not counted as opens', async () => {
    const jwt = await signup('owner@example.com')
    const rec = await sentEmail(jwt)

    expect((await senderView(jwt, rec.trackingId)).status).toBe(204)
    await pixel(rec.trackingToken)

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(0)
    expect(t.status).toBe('sent')
    expect(await OpenEvent.countDocuments({})).toBe(0)
  })

  it('a real recipient open after the sender left the thread is counted', async () => {
    const jwt = await signup('owner@example.com')
    const rec = await sentEmail(jwt)

    await senderView(jwt, rec.trackingId)
    await senderView(jwt, rec.trackingId, { closing: true })
    // Closing keeps a 10 s grace; once it has passed, the recipient's open counts again.
    await Tracking.updateOne({ _id: rec.trackingId }, { $set: { senderViewUntil: new Date(Date.now() - 1000) } })
    await pixel(rec.trackingToken)

    const t = await Tracking.findById(rec.trackingId).lean()
    expect(t.openCount).toBe(1)
    expect(t.status).toBe('opened')
  })

  it('a pixel load right after the sender leaves is still ignored (grace)', async () => {
    const jwt = await signup('owner@example.com')
    const rec = await sentEmail(jwt)

    await senderView(jwt, rec.trackingId)
    await senderView(jwt, rec.trackingId, { closing: true })
    await pixel(rec.trackingToken)

    expect((await Tracking.findById(rec.trackingId).lean()).openCount).toBe(0)
  })

  it('a heartbeat keeps the window open and does not move its start forward', async () => {
    const jwt = await signup('owner@example.com')
    const rec = await sentEmail(jwt)

    await senderView(jwt, rec.trackingId)
    const first = await Tracking.findById(rec.trackingId).lean()
    await new Promise((r) => setTimeout(r, 20))
    await senderView(jwt, rec.trackingId)
    const second = await Tracking.findById(rec.trackingId).lean()

    expect(second.senderViewFrom.getTime()).toBe(first.senderViewFrom.getTime())
    expect(second.senderViewUntil.getTime()).toBeGreaterThan(first.senderViewUntil.getTime())
  })

  it('only the owner can report sender views, and bad bodies are rejected', async () => {
    const owner = await signup('owner@example.com')
    const other = await signup('other@example.com')
    const rec = await sentEmail(owner)

    expect((await senderView(other, rec.trackingId)).status).toBe(404)
    expect((await senderView(owner, rec.trackingId, { closing: 'yes' })).status).toBe(400)
    expect((await Tracking.findById(rec.trackingId).lean()).senderViewUntil).toBeNull()
  })
})
