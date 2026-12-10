import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import { config } from '../src/config/env.js'

let mongod
let app
const User = () => mongoose.model('User')

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_onboarding'))
  app = createApp()
})
afterAll(async () => {
  await disconnectDb()
  await mongod?.stop()
})
beforeEach(async () => {
  await User().deleteMany({})
})
afterEach(() => {
  vi.restoreAllMocks()
  config.googleClientId = ''
})

const signup = async (email = 'u@example.com') =>
  (await request(app).post('/api/auth/register').send({ email, password: 'password123' })).body

describe('plan selection (onboarding)', () => {
  it('a new account is not onboarded; choosing Free completes onboarding', async () => {
    const { token, user } = await signup()
    expect(user).toMatchObject({ plan: null, onboarded: false })

    const res = await request(app).post('/api/auth/plan').set('Authorization', `Bearer ${token}`).send({ plan: 'free' })
    expect(res.status).toBe(200)
    expect(res.body.user).toMatchObject({ plan: 'free', onboarded: true })

    const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)
    expect(me.body.user).toMatchObject({ plan: 'free', onboarded: true })
    const login = await request(app).post('/api/auth/login').send({ email: 'u@example.com', password: 'password123' })
    expect(login.body.user.onboarded).toBe(true)
  })

  it('rejects paid/unknown plans and unauthenticated requests', async () => {
    const { token } = await signup()
    for (const plan of ['pro', 'team', 'nope']) {
      const res = await request(app).post('/api/auth/plan').set('Authorization', `Bearer ${token}`).send({ plan })
      expect(res.status).toBe(400)
    }
    expect((await request(app).post('/api/auth/plan').send({ plan: 'free' })).status).toBe(401)
    expect((await User().findOne({})).onboardedAt).toBeNull()
  })
})

describe('Google sign-in accounts', () => {
  it('a Google-only account cannot log in with a password', async () => {
    await User().create({ email: 'g@gmail.com', passwordHash: null })
    const res = await request(app).post('/api/auth/login').send({ email: 'g@gmail.com', password: 'anything123' })
    expect(res.status).toBe(401)
  })
})
