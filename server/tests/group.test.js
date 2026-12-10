import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import request from 'supertest'
import mongoose from 'mongoose'
import { MongoMemoryServer } from 'mongodb-memory-server'
import { createApp } from '../src/app.js'
import { connectDb, disconnectDb } from '../src/config/db.js'
import Tracking from '../src/models/Tracking.js'
import EmailGroup from '../src/models/EmailGroup.js'
import Link from '../src/models/Link.js'
import OpenEvent from '../src/models/OpenEvent.js'
import ClickEvent from '../src/models/ClickEvent.js'
import User from '../src/models/User.js'
import { config } from '../src/config/env.js'
import { seal, open } from '../src/services/secretBox.service.js'
import { PIXEL_PLACEHOLDER, cleanCopy, linkPlaceholder, personalize } from '../src/controllers/group.controller.js'
import { smtpTransport, toSmtpData } from '../src/services/smtp.service.js'
import { buildMime } from '../src/services/gmail.service.js'

let mongod
let app
const saved = {}

const signup = async (email) => (await request(app).post('/api/auth/register').send({ email, password: 'password123' })).body.token
const authed = (jwt, req) => req.set('Authorization', `Bearer ${jwt}`)

const TEMPLATE = `<div>Hi team, see <a href="${linkPlaceholder(0)}">the deck</a> and <a href="${linkPlaceholder(1)}">notes</a>.</div><img src="${PIXEL_PLACEHOLDER}">`
const RECIPIENTS = [
  { email: 'yash@example.com', name: 'Yash', type: 'TO' },
  { email: 'priya@example.com', name: 'Priya', type: 'CC' },
  { email: 'amit@example.com', name: 'Amit', type: 'BCC' },
]
const groupBody = (over = {}) => ({
  subject: 'Quarterly plan',
  fromEmail: 'owner@gmail.com',
  gmailBase: 'https://mail.google.com/mail/u/0/',
  html: TEMPLATE,
  links: [{ url: 'https://example.com/deck', label: 'the deck' }, { url: 'https://example.com/notes', label: 'notes' }],
  recipients: RECIPIENTS,
  ...over,
})
const sendGroup = (jwt, body = groupBody()) => authed(jwt, request(app).post('/api/tracking/group/send')).send(body)

/** Decodes the raw MIME of a captured Gmail send: { to, html }. */
function decodeSend(init) {
  const raw = Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8')
  const to = /^To: (.*)$/m.exec(raw)[1].trim()
  const htmlPart = raw.split('Content-Type: text/html; charset="UTF-8"')[1]
  const b64 = htmlPart.split('\r\n\r\n')[1].split('--mp_')[0].replace(/\s+/g, '')
  return { to, raw, html: Buffer.from(b64, 'base64').toString('utf8') }
}

/** Fake Google: token endpoint + Gmail send / list / delete / insert. `failFor` makes the send to that address fail. */
function mockGoogle({ failFor = [], tokenError, grantedScope = 'https://www.googleapis.com/auth/gmail.send', sentCopies = 0 } = {}) {
  const sends = []
  const api = { deleted: [], inserted: [], listed: 0 }
  let n = 0
  const fetchMock = vi.fn(async (url, init = {}) => {
    const u = String(url)
    const json = (status, body) => ({ ok: status < 400, status, json: async () => body })
    if (u === 'https://oauth2.googleapis.com/token') {
      if (tokenError) return json(400, { error: tokenError })
      const params = new URLSearchParams(init.body)
      if (params.get('grant_type') === 'authorization_code') {
        const idPayload = Buffer.from(JSON.stringify({ aud: config.googleClientId, email: 'Owner@Gmail.com', email_verified: true })).toString('base64url')
        return json(200, {
          access_token: 'at-1',
          refresh_token: 'rt-secret-123',
          expires_in: 3600,
          scope: `openid https://www.googleapis.com/auth/userinfo.email ${grantedScope}`,
          id_token: `h.${idPayload}.s`,
        })
      }
      return json(200, { access_token: `at-${++n}`, expires_in: 3600 })
    }
    if (u.startsWith('https://oauth2.googleapis.com/revoke')) return json(200, {})
    if (u === 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send') {
      const msg = decodeSend(init)
      sends.push(msg)
      if (failFor.some((e) => msg.to.includes(e))) return json(400, { error: { message: 'Invalid To header' } })
      return json(200, { id: `18c${String(sends.length).padStart(13, '0')}`, threadId: 't1' })
    }
    if (u.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages?q=')) {
      api.listed++
      api.query = decodeURIComponent(u.split('q=')[1].split('&')[0])
      const live = Array.from({ length: sentCopies }, (_, i) => `aa${i}`).filter((id) => !api.deleted.includes(id))
      return json(200, { messages: [...live, ...api.inserted.map((m) => m.id)].map((id) => ({ id })) })
    }
    if (init.method === 'DELETE' && u.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages/')) {
      api.deleted.push(u.split('/').pop())
      return { ok: true, status: 204, json: async () => ({}) }
    }
    if (u.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/messages?internalDateSource')) {
      const body = JSON.parse(init.body)
      const raw = Buffer.from(body.raw, 'base64url').toString('utf8')
      const m = { id: `19d${String(api.inserted.length + 1).padStart(13, '0')}`, raw, labelIds: body.labelIds }
      api.inserted.push(m)
      return json(200, { id: m.id, threadId: 't9' })
    }
    throw new Error(`unexpected fetch ${u}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return { sends, fetchMock, api }
}

/** Fake Gmail SMTP: records every envelope + message. */
function mockSmtp({ failFor = [] } = {}) {
  const calls = []
  smtpTransport.sendAll = async ({ user, accessToken, messages }) => {
    calls.push({ user, accessToken, messages })
    return messages.map((m) => (failFor.includes(m.to) ? { ok: false, error: 'SMTP 550: no such user' } : { ok: true }))
  }
  return calls
}
const realSendAll = smtpTransport.sendAll

async function connectGmail(jwt, email = 'owner@gmail.com', mode) {
  const user = await User.findOne({}).sort({ createdAt: -1 })
  user.gmailSend = { email, refreshTokenEnc: seal(`rt-${jwt.slice(-6)}`), connectedAt: new Date(), ...(mode ? { mode } : {}) }
  await user.save()
}

beforeAll(async () => {
  mongod = await MongoMemoryServer.create()
  await connectDb(mongod.getUri('mailpulse_group'))
  app = createApp()
  Object.assign(saved, { id: config.googleClientId, secret: config.googleClientSecret, win: config.ignoreOpensWithinSeconds })
})
afterAll(async () => {
  Object.assign(config, { googleClientId: saved.id, googleClientSecret: saved.secret, ignoreOpensWithinSeconds: saved.win })
  await disconnectDb()
  await mongod?.stop()
})
beforeEach(async () => {
  config.googleClientId = 'cid.apps.googleusercontent.com'
  config.googleClientSecret = 'secret'
  config.ignoreOpensWithinSeconds = 0
  await Promise.all([Tracking, EmailGroup, Link, OpenEvent, ClickEvent, User].map((M) => M.deleteMany({})))
})
afterEach(() => {
  vi.unstubAllGlobals()
  smtpTransport.sendAll = realSendAll
})

describe('MIME and templates', () => {
  it('each copy lists only its own recipient and gets its own pixel and links', () => {
    const html = personalize(TEMPLATE, 'https://api/track/AAA.gif', ['https://api/l/L0', 'https://api/l/L1'])
    expect(html).toContain('src="https://api/track/AAA.gif"')
    expect(html).toContain('href="https://api/l/L0"')
    expect(html).toContain('href="https://api/l/L1"')
    expect(html).not.toContain('mailpulse.invalid')
    const raw = buildMime({ to: '"Yash" <yash@example.com>', subject: 'Plan ✓', html })
    expect(raw).toMatch(/^To: "Yash" <yash@example.com>\r\n/)
    expect(raw).toContain('Subject: =?UTF-8?B?')
    expect(raw).not.toMatch(/^(Cc|Bcc):/m)
  })

  it('does not confuse link placeholder 1 with 10', () => {
    const t = `<a href="${linkPlaceholder(1)}">a</a><a href="${linkPlaceholder(10)}">b</a>`
    const targets = Array.from({ length: 11 }, (_, i) => `https://x/${i}`)
    expect(personalize(t, '', targets)).toBe('<a href="https://x/1">a</a><a href="https://x/10">b</a>')
  })

  it('seals refresh tokens (not stored in plain text)', () => {
    const sealed = seal('rt-secret-123')
    expect(sealed).not.toContain('rt-secret-123')
    expect(open(sealed)).toBe('rt-secret-123')
  })
})

describe('connect Gmail', () => {
  it('status, consent URL, callback stores an encrypted token', async () => {
    const jwt = await signup('owner@example.com')
    const st = await authed(jwt, request(app).get('/api/gmail/status'))
    expect(st.body).toMatchObject({ configured: true, connected: false })

    const c = await authed(jwt, request(app).post('/api/gmail/connect')).send({})
    const url = new URL(c.body.url)
    expect(url.searchParams.get('scope')).toContain('https://mail.google.com/') // default mode: normal-looking emails
    expect(url.searchParams.get('access_type')).toBe('offline')

    mockGoogle()
    const cb = await request(app).get('/api/gmail/callback').query({ code: 'c1', state: url.searchParams.get('state') })
    expect(cb.status).toBe(302)
    expect(cb.headers.location).toContain('/email-tracking?gmail=connected')

    const user = await User.findOne({ email: 'owner@example.com' }).lean()
    expect(user.gmailSend.email).toBe('owner@gmail.com')
    expect(user.gmailSend.refreshTokenEnc).not.toContain('rt-secret-123')
    expect(open(user.gmailSend.refreshTokenEnc)).toBe('rt-secret-123')

    const st2 = await authed(jwt, request(app).get('/api/gmail/status'))
    // Only gmail.send was granted -> split mode, and the server (normal mode) asks to reconnect.
    expect(st2.body).toMatchObject({ connected: true, email: 'owner@gmail.com', mode: 'split', serverMode: 'normal', needsReconnect: true })
    expect(JSON.stringify(st2.body)).not.toContain('rt-')

    expect((await authed(jwt, request(app).delete('/api/gmail/connect'))).status).toBe(204)
    expect((await authed(jwt, request(app).get('/api/gmail/status'))).body.connected).toBe(false)
  })

  it('full Gmail access -> normal mode, no reconnect needed', async () => {
    const jwt = await signup('owner@example.com')
    const c = await authed(jwt, request(app).post('/api/gmail/connect')).send({})
    mockGoogle({ grantedScope: 'https://mail.google.com/' })
    await request(app).get('/api/gmail/callback').query({ code: 'c1', state: new URL(c.body.url).searchParams.get('state') })
    const st = await authed(jwt, request(app).get('/api/gmail/status'))
    expect(st.body).toMatchObject({ connected: true, mode: 'normal', needsReconnect: false })
  })

  it('rejects a forged or expired state', async () => {
    mockGoogle()
    const cb = await request(app).get('/api/gmail/callback').query({ code: 'c1', state: 'nope' })
    expect(cb.headers.location).toContain('gmail=error')
    expect(await User.countDocuments({ 'gmailSend.email': { $ne: null } })).toBe(0)
  })

  it('"Give permission" returns to the dashboard page it came from, never to another host', async () => {
    const jwt = await signup('owner@example.com')
    mockGoogle()
    const go = async (returnTo) => {
      const c = await authed(jwt, request(app).post('/api/gmail/connect')).send({ returnTo })
      const cb = await request(app).get('/api/gmail/callback').query({ code: 'c1', state: new URL(c.body.url).searchParams.get('state') })
      return cb.headers.location
    }
    expect(await go('/email-tracking/abc?from=%2Femail-tracking')).toBe(
      `${config.clientUrl}/email-tracking/abc?from=%2Femail-tracking&gmail=connected`,
    )
    expect(await go('//evil.example')).toBe(`${config.clientUrl}/email-tracking?gmail=connected`)
  })
})

describe('Continue with Google (sign-in + Gmail permission on one screen)', () => {
  const NONCE = 'n0nce-abcdefghijklmnop'
  const start = async (from = 'signup') => {
    const res = await request(app).post('/api/auth/google/start').send({ from, nonce: NONCE })
    expect(res.status).toBe(200)
    return new URL(res.body.url)
  }
  const finish = async (url, query = { code: 'c1' }) => {
    const cb = await request(app).get('/api/gmail/callback').query({ ...query, state: url.searchParams.get('state') })
    expect(cb.status).toBe(302)
    const loc = new URL(cb.headers.location)
    expect(`${loc.origin}${loc.pathname}`).toBe(`${config.clientUrl}/auth/google`)
    return new URLSearchParams(loc.hash.slice(1))
  }

  it('asks for the identity and Gmail sending in one consent, then signs in and stores the grant', async () => {
    const url = await start()
    expect(url.searchParams.get('scope')).toContain('openid')
    expect(url.searchParams.get('scope')).toContain('https://mail.google.com/')
    expect(url.searchParams.get('prompt')).toBe('select_account')

    mockGoogle({ grantedScope: 'https://mail.google.com/' })
    const back = await finish(url)
    expect(back.get('from')).toBe('signup')
    expect(back.get('nonce')).toBe(NONCE)
    const me = await authed(back.get('token'), request(app).get('/api/auth/me'))
    expect(me.body.user).toMatchObject({ email: 'owner@gmail.com', onboarded: false })

    const user = await User.findOne({ email: 'owner@gmail.com' }).lean()
    expect(user.gmailSend).toMatchObject({ email: 'owner@gmail.com', mode: 'normal' })
    expect(open(user.gmailSend.refreshTokenEnc)).toBe('rt-secret-123')
  })

  it('unticked Gmail permission still signs in, with nothing stored for group sends', async () => {
    mockGoogle({ grantedScope: '' })
    const back = await finish(await start('login'))
    expect(back.get('error')).toBeNull()
    expect((await authed(back.get('token'), request(app).get('/api/auth/me'))).status).toBe(200)
    const user = await User.findOne({ email: 'owner@gmail.com' }).lean()
    expect(user.gmailSend?.refreshTokenEnc ?? null).toBeNull()
  })

  it('a returning user without a new refresh token keeps the stored grant; same account, no duplicate', async () => {
    mockGoogle({ grantedScope: 'https://mail.google.com/' })
    await finish(await start())
    vi.unstubAllGlobals()
    const fetchMock = mockGoogle({ grantedScope: 'https://mail.google.com/' }).fetchMock
    fetchMock.mockImplementationOnce(async () => {
      const idPayload = Buffer.from(JSON.stringify({ aud: config.googleClientId, email: 'owner@gmail.com', email_verified: true })).toString('base64url')
      return { ok: true, status: 200, json: async () => ({ access_token: 'at', scope: 'openid https://mail.google.com/', id_token: `h.${idPayload}.s` }) }
    })
    const back = await finish(await start('login'))
    expect(back.get('token')).toBeTruthy()
    expect(await User.countDocuments({})).toBe(1)
    const user = await User.findOne({}).lean()
    expect(open(user.gmailSend.refreshTokenEnc)).toBe('rt-secret-123')
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/revoke'))).toBe(false)
  })

  it('cancelled Google screen and failed token exchange come back as errors without a session', async () => {
    mockGoogle()
    const denied = await finish(await start(), { error: 'access_denied' })
    expect(denied.get('error')).toBe('denied')
    expect(denied.get('token')).toBeNull()
    vi.unstubAllGlobals()
    mockGoogle({ tokenError: 'invalid_request' })
    expect((await finish(await start())).get('error')).toBe('failed')
    expect(await User.countDocuments({})).toBe(0)
  })

  it('is 501 without a client secret, and needs a nonce', async () => {
    expect((await request(app).post('/api/auth/google/start').send({ from: 'login' })).status).toBe(400)
    config.googleClientSecret = ''
    expect((await request(app).post('/api/auth/google/start').send({ nonce: NONCE })).status).toBe(501)
  })
})

describe('group send, normal mode (looks like one normal email)', () => {
  it('every copy shows the real To/Cc, goes to one recipient, and Sent keeps one clean email', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt, 'owner@gmail.com', 'normal')
    const { api } = mockGoogle({ sentCopies: 3 })
    const smtp = mockSmtp()

    const res = await sendGroup(jwt, groupBody({ fromName: 'Deep Patel' }))
    expect(res.status).toBe(201)
    expect(res.body.mode).toBe('normal')
    expect(res.body.sent).toHaveLength(3)

    // One SMTP session, one envelope recipient per copy.
    expect(smtp).toHaveLength(1)
    expect(smtp[0].user).toBe('owner@gmail.com')
    const msgs = smtp[0].messages
    expect(msgs.map((m) => m.to)).toEqual(['yash@example.com', 'priya@example.com', 'amit@example.com'])
    const header = (raw, name) => new RegExp(`^${name}: (.*)$`, 'm').exec(raw)?.[1]?.trim()
    for (const m of msgs) {
      expect(header(m.raw, 'From')).toBe('"Deep Patel" <owner@gmail.com>')
      expect(header(m.raw, 'To')).toBe('"Yash" <yash@example.com>')
      expect(header(m.raw, 'Cc')).toBe('"Priya" <priya@example.com>')
      expect(header(m.raw, 'Bcc')).toBeUndefined() // BCC stays private
    }
    const ids = new Set(msgs.map((m) => header(m.raw, 'Message-ID')))
    expect(ids.size).toBe(1) // same Message-ID: replies thread with the single Sent email
    const pixels = msgs.map((m) => /\/track\/([A-Za-z0-9_-]+)\.gif/.exec(decodeSend({ body: JSON.stringify({ raw: Buffer.from(m.raw).toString('base64url') }) }).html)[1])
    expect(new Set(pixels).size).toBe(3)

    // Sent folder: the 3 SMTP copies are deleted, one clean copy (all recipients, Bcc, no pixel) is kept.
    expect(api.query).toContain('in:sent rfc822msgid:mailpulse.')
    expect(api.deleted.sort()).toEqual(['aa0', 'aa1', 'aa2'])
    expect(api.inserted).toHaveLength(1)
    const kept = api.inserted[0]
    expect(kept.labelIds).toEqual(['SENT'])
    expect(header(kept.raw, 'Bcc')).toBe('"Amit" <amit@example.com>')
    expect(header(kept.raw, 'Message-ID')).toBe([...ids][0])
    const keptHtml = decodeSend({ body: JSON.stringify({ raw: Buffer.from(kept.raw).toString('base64url') }) }).html
    expect(keptHtml).not.toContain('/track/')
    expect(keptHtml).toContain('href="https://example.com/deck"')

    const rows = await Tracking.find({ groupId: res.body.groupId }).lean()
    expect(rows.every((r) => r.gmailLink === `https://mail.google.com/mail/u/0/#inbox/${kept.id}`)).toBe(true)
  })

  it('a refused recipient keeps no record; the others are tracked', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt, 'owner@gmail.com', 'normal')
    mockGoogle({ sentCopies: 2 })
    mockSmtp({ failFor: ['priya@example.com'] })
    const res = await sendGroup(jwt)
    expect(res.status).toBe(201)
    expect(res.body.failed.map((f) => f.email)).toEqual(['priya@example.com'])
    expect(await Tracking.countDocuments({})).toBe(2)
  })

  it('clean copy helper and SMTP dot-stuffing', () => {
    expect(cleanCopy(TEMPLATE, ['https://a/', 'https://b/'])).toBe('<div>Hi team, see <a href="https://a/">the deck</a> and <a href="https://b/">notes</a>.</div>')
    expect(toSmtpData('a\n.b\r\n..c')).toBe('a\r\n..b\r\n...c\r\n.\r\n')
  })
})

describe('group send, split mode', () => {
  it('sends one copy per recipient, each with its own pixel, links and Tracking', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt)
    const { sends } = mockGoogle()

    const res = await sendGroup(jwt)
    expect(res.status).toBe(201)
    expect(res.body.sent.map((s) => s.email)).toEqual(['yash@example.com', 'priya@example.com', 'amit@example.com'])
    expect(res.body.failed).toEqual([])

    // One Gmail message per recipient, each addressed ONLY to that recipient (BCC stays private).
    expect(sends).toHaveLength(3)
    expect(sends.map((s) => s.to)).toEqual(['"Yash" <yash@example.com>', '"Priya" <priya@example.com>', '"Amit" <amit@example.com>'])
    for (const s of sends) {
      expect(s.raw).not.toMatch(/^(Cc|Bcc):/m)
      expect(s.html).not.toContain('mailpulse.invalid')
    }
    const pixels = sends.map((s) => /\/track\/([A-Za-z0-9_-]+)\.gif/.exec(s.html)[1])
    expect(new Set(pixels).size).toBe(3)
    const deckLinks = sends.map((s) => /href="(https:\/\/api\.example\.test\/l\/[^"]+)"/.exec(s.html)[1])
    expect(new Set(deckLinks).size).toBe(3)

    const rows = await Tracking.find({ groupId: res.body.groupId }).lean()
    expect(rows).toHaveLength(3)
    expect(rows.map((r) => r.recipient).sort()).toEqual(['amit@example.com', 'priya@example.com', 'yash@example.com'])
    expect(rows.find((r) => r.recipient === 'amit@example.com').recipientType).toBe('BCC')
    expect(rows.every((r) => /^https:\/\/mail\.google\.com\/mail\/u\/0\/#inbox\/18c/.test(r.gmailLink))).toBe(true)
    expect(await Link.countDocuments({})).toBe(6)
    expect(await EmailGroup.countDocuments({})).toBe(1)
  })

  it('an open is counted only for the recipient who opened, in open order', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt)
    const { sends } = mockGoogle()
    const res = await sendGroup(jwt)
    const tokenOf = (email) => /\/track\/([A-Za-z0-9_-]+)\.gif/.exec(sends.find((s) => s.to.includes(email)).html)[1]
    await Tracking.updateMany({}, { $set: { sentAt: new Date(Date.now() - 3600_000) } })

    await request(app).get(`/track/${tokenOf('yash@example.com')}.gif`)
    await new Promise((r) => setTimeout(r, 15))
    await request(app).get(`/track/${tokenOf('priya@example.com')}.gif`)
    await request(app).get(`/track/${tokenOf('yash@example.com')}.gif`) // Yash again: count only

    const g = await authed(jwt, request(app).get(`/api/tracking/groups/${res.body.groupId}`))
    expect(g.status).toBe(200)
    expect(g.body.opened).toBe(2)
    expect(g.body.recipients.map((r) => [r.recipientName, r.openCount])).toEqual([
      ['Yash', 2],
      ['Priya', 1],
      ['Amit', 0],
    ])
    expect(g.body.recipients[0]).toMatchObject({ groupId: res.body.groupId, recipientType: 'TO' })
    expect(g.body.opens.map((o) => g.body.recipients.find((r) => r.id === o.trackingId).recipientName)).toEqual(['Yash', 'Priya', 'Yash'])

    // Feed + overview carry the name, so notifications can say "Yash opened your email".
    const feed = await authed(jwt, request(app).get('/api/tracking/feed?type=opens'))
    expect(feed.body.items.map((i) => i.recipientName)).toEqual(['Yash', 'Priya', 'Yash'])
    const ov = await authed(jwt, request(app).get('/api/tracking/overview'))
    expect(ov.body.activity.map((a) => a.recipientName).sort()).toEqual(['Priya', 'Yash'])
  })

  it('a link click is counted only for the recipient who clicked, per link, with times', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt)
    const { sends } = mockGoogle()
    const res = await sendGroup(jwt)
    // Link hrefs of one recipient's copy, in template order: [deck, notes].
    const linksOf = (email) =>
      [...sends.find((s) => s.to.includes(email)).html.matchAll(/href="[^"]*\/l\/([A-Za-z0-9_-]+)"/g)].map((m) => m[1])
    await Tracking.updateMany({}, { $set: { sentAt: new Date(Date.now() - 3600_000) } })
    const [yashDeck] = linksOf('yash@example.com')
    const [, priyaNotes] = linksOf('priya@example.com')
    expect(yashDeck).not.toBe(linksOf('priya@example.com')[0]) // every recipient has their own link token

    const hit = await request(app).get(`/l/${priyaNotes}`)
    expect(hit.status).toBe(302)
    expect(hit.headers.location).toBe('https://example.com/notes')
    await Link.updateMany({}, { $set: { lastClickedAt: new Date(Date.now() - 60_000) } }) // later, not a double-click
    await request(app).get(`/l/${priyaNotes}`)
    await request(app).get(`/l/${yashDeck}`)

    const g = await authed(jwt, request(app).get(`/api/tracking/groups/${res.body.groupId}`))
    expect(g.body.clicked).toBe(2)
    const byName = Object.fromEntries(g.body.recipients.map((r) => [r.recipientName, r.clickCount]))
    expect(byName).toEqual({ Yash: 1, Priya: 2, Amit: 0 })
    const name = (id) => g.body.recipients.find((r) => r.id === id).recipientName
    const notes = g.body.links.find((l) => l.url === 'https://example.com/notes')
    expect(notes).toMatchObject({ label: 'notes', totalClicks: 2 })
    expect(notes.recipients.map((r) => [name(r.trackingId), r.clickCount])).toEqual([['Priya', 2]])
    expect(notes.recipients[0].firstClickedAt).toBeTruthy()
    const deck = g.body.links.find((l) => l.url === 'https://example.com/deck')
    expect(deck.recipients.map((r) => name(r.trackingId))).toEqual(['Yash'])
    expect(g.body.clicks.map((c) => [name(c.trackingId), c.url])).toEqual([
      ['Priya', 'https://example.com/notes'],
      ['Priya', 'https://example.com/notes'],
      ['Yash', 'https://example.com/deck'],
    ])

    // The feed names the person and the link, so a notification can say "Priya clicked a link".
    const feed = await authed(jwt, request(app).get('/api/tracking/feed?type=clicks'))
    expect(feed.body.items.map((i) => [i.recipientName, i.url])).toContainEqual(['Yash', 'https://example.com/deck'])
  })

  it('falls back (nothing created) when Gmail is not connected or is another account', async () => {
    const jwt = await signup('owner@example.com')
    mockGoogle()
    const a = await sendGroup(jwt)
    expect(a.status).toBe(409)
    expect(a.body.code).toBe('GMAIL_NOT_CONNECTED')

    await connectGmail(jwt, 'other@gmail.com')
    const b = await sendGroup(jwt)
    expect(b.body.code).toBe('GMAIL_ACCOUNT_MISMATCH')
    expect(await Tracking.countDocuments({})).toBe(0)
    expect(await EmailGroup.countDocuments({})).toBe(0)
  })

  it('the whole-email fallback record remembers why, so the dashboard can warn', async () => {
    const jwt = await signup('owner@example.com')
    const created = await authed(jwt, request(app).post('/api/tracking')).send({
      recipient: 'yash@example.com, priya@example.com',
      subject: 'Plan',
      groupFallback: 'no_permission',
    })
    expect(created.status).toBe(201)
    const one = await authed(jwt, request(app).get(`/api/tracking/${created.body.trackingId}`))
    expect(one.body.groupFallback).toBe('no_permission')
    const plain = await authed(jwt, request(app).post('/api/tracking')).send({ recipient: 'a@example.com' })
    expect((await authed(jwt, request(app).get(`/api/tracking/${plain.body.trackingId}`))).body.groupFallback).toBeNull()
    expect((await authed(jwt, request(app).post('/api/tracking')).send({ groupFallback: 'other' })).status).toBe(400)
  })

  it('a revoked Gmail grant disconnects and falls back without creating records', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt)
    mockGoogle({ tokenError: 'invalid_grant' })
    const res = await sendGroup(jwt)
    expect(res.status).toBe(409)
    expect(res.body.code).toBe('GMAIL_NOT_CONNECTED')
    expect(await Tracking.countDocuments({})).toBe(0)
    expect((await User.findOne({}).lean()).gmailSend.refreshTokenEnc).toBeNull()
  })

  it('partial failure: only delivered copies keep a record', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt)
    mockGoogle({ failFor: ['priya@example.com'] })
    const res = await sendGroup(jwt)
    expect(res.status).toBe(201)
    expect(res.body.sent.map((s) => s.email)).toEqual(['yash@example.com', 'amit@example.com'])
    expect(res.body.failed).toEqual([{ email: 'priya@example.com', name: 'Priya', type: 'CC', error: 'Invalid To header' }])
    expect(await Tracking.countDocuments({})).toBe(2)
    expect(await Link.countDocuments({})).toBe(4)
    expect((await EmailGroup.findById(res.body.groupId).lean()).recipientCount).toBe(2)
  })

  it('all copies failing removes the group and reports GMAIL_SEND_FAILED', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt)
    mockGoogle({ failFor: ['@example.com'] })
    const res = await sendGroup(jwt)
    expect(res.status).toBe(502)
    expect(res.body.code).toBe('GMAIL_SEND_FAILED')
    expect(await Tracking.countDocuments({})).toBe(0)
    expect(await EmailGroup.countDocuments({})).toBe(0)
  })

  it('validates: needs 2+ different recipients and the pixel placeholder; owner-only group view', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt)
    mockGoogle()
    const dup = await sendGroup(jwt, groupBody({ recipients: [RECIPIENTS[0], { ...RECIPIENTS[0], type: 'CC' }] }))
    expect(dup.body.code).toBe('NOT_A_GROUP')
    const noPixel = await sendGroup(jwt, groupBody({ html: '<p>hi</p>' }))
    expect(noPixel.body.code).toBe('BAD_TEMPLATE')
    expect((await sendGroup(jwt, groupBody({ recipients: [RECIPIENTS[0]] }))).status).toBe(400)

    const ok = await sendGroup(jwt)
    const other = await signup('intruder@example.com')
    expect((await authed(other, request(app).get(`/api/tracking/groups/${ok.body.groupId}`))).status).toBe(404)
  })

  it('deleting every recipient record removes the group', async () => {
    const jwt = await signup('owner@example.com')
    await connectGmail(jwt)
    mockGoogle()
    const res = await sendGroup(jwt)
    for (const s of res.body.sent) {
      expect((await authed(jwt, request(app).delete(`/api/tracking/${s.trackingId}`))).status).toBe(204)
    }
    expect(await EmailGroup.countDocuments({})).toBe(0)
  })
})
