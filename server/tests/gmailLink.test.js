import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import Tracking from '../src/models/Tracking.js'

let mongod
let app

const signup = async (email) => (await request(app).post('/api/auth/register').send({ email, password: 'password123' })).body.token
const auth = (jwt) => (req) => req.set('Authorization', `Bearer ${jwt}`)
const saveLink = (jwt, id, body) => auth(jwt)(request(app).post(`/api/tracking/${id}/gmail-link`)).send(body)
const create = (jwt) => auth(jwt)(request(app).post('/api/tracking')).send({ recipient: 'a@x.com', subject: 'Leave' })

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_gmail_link'))
  app = createApp()
})
afterAll(async () => {
  await disconnectDb()
  await mongod?.stop()
})
beforeEach(async () => {
  await Promise.all([Tracking.deleteMany({}), mongoose.model('User').deleteMany({})])
})

describe('saved Gmail link of a sent email', () => {
  it('stores the Gmail account page + message id and returns it with the email', async () => {
    const jwt = await signup('owner@example.com')
    const { body: rec } = await create(jwt)
    const res = await saveLink(jwt, rec.id ?? rec.trackingId, { base: 'https://mail.google.com/mail/u/0/', messageId: '1A240A0199352B54' })
    expect(res.status).toBe(204)

    const list = await auth(jwt)(request(app).get('/api/tracking')).query({ limit: 5 })
    expect(list.body.items[0].gmailLink).toBe('https://mail.google.com/mail/u/0/#inbox/1a240a0199352b54')
  })

  it('rejects anything that is not a Gmail account page and a hex message id', async () => {
    const jwt = await signup('owner@example.com')
    const { body: rec } = await create(jwt)
    const id = rec.id ?? rec.trackingId
    const bad = [
      { base: 'https://evil.example/mail/u/0/', messageId: '1a240a0199352b54' },
      { base: 'https://mail.google.com.evil.example/mail/u/0/', messageId: '1a240a0199352b54' },
      { base: 'https://mail.google.com/mail/u/0/?x=1', messageId: '1a240a0199352b54' },
      { base: 'https://mail.google.com/mail/u/0/', messageId: 'zz../../x' },
      { base: 'https://mail.google.com/mail/u/0/', messageId: '1a240a0199352b54#inbox' },
    ]
    for (const body of bad) {
      expect((await saveLink(jwt, id, body)).status).toBe(400)
    }
    expect((await Tracking.findById(id).lean()).gmailLink).toBe('')
  })

  it('only the owner can save a link for an email', async () => {
    const owner = await signup('owner@example.com')
    const other = await signup('other@example.com')
    const { body: rec } = await create(owner)
    const res = await saveLink(other, rec.id ?? rec.trackingId, { base: 'https://mail.google.com/mail/u/0/', messageId: '1a240a0199352b54' })
    expect(res.status).toBe(404)
  })
})
