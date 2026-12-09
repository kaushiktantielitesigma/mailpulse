#!/usr/bin/env node
// Phase 0 prototype for per-recipient group tracking (Option 1: gmail.send scope).
// Standalone: does not touch the app, the database or the tracking records.
//
// It answers four questions on a TEST Gmail account:
//   1. Can we get a gmail.send token once, then send later with NO popup (refresh token)?
//   2. Does an email sent through the Gmail API look the same as one sent from Gmail compose?
//   3. What appears in the sender's Sent folder when one compose becomes N copies?
//   4. Does a reply land in the right thread (threadId + In-Reply-To)?
//
// Setup (once):
//   Google Cloud console -> APIs & Services -> enable "Gmail API".
//   OAuth consent screen: add scope .../auth/gmail.send, add your test Gmail as a Test user.
//   Credentials -> Create OAuth client ID -> type "Desktop app". Copy its id and secret.
//
// Usage (from the server folder):
//   set GOOGLE_PROTO_CLIENT_ID=...   and   GOOGLE_PROTO_CLIENT_SECRET=...   (or put them in server/.env)
//   node --env-file-if-exists=.env scripts/gmail-send-prototype.mjs auth
//   node --env-file-if-exists=.env scripts/gmail-send-prototype.mjs token
//   node --env-file-if-exists=.env scripts/gmail-send-prototype.mjs send --to a@x.com --cc b@x.com,c@x.com --bcc d@x.com
//        [--subject "Hi"] [--html body.html] [--pixel-base https://xxxx.trycloudflare.com]
//        [--thread-id <id> --in-reply-to "<msg-id@mail.gmail.com>"]

import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const SCOPE = 'https://www.googleapis.com/auth/gmail.send'
const TOKEN_FILE = join(dirname(fileURLToPath(import.meta.url)), '.gmail-proto-token.json')
const CLIENT_ID = process.env.GOOGLE_PROTO_CLIENT_ID
const CLIENT_SECRET = process.env.GOOGLE_PROTO_CLIENT_SECRET
const MAX_RECIPIENTS = 20

const b64url = (buf) => Buffer.from(buf).toString('base64url')

function need(cond, msg) {
  if (!cond) {
    console.error(`Error: ${msg}`)
    process.exit(1)
  }
}

function parseArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) continue
    const key = argv[i].slice(2)
    const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true'
    out[key] = val
  }
  return out
}

const list = (s) => (s ? s.split(',').map((x) => x.trim()).filter(Boolean) : [])

// ---------- 1. One-time consent (the only time a Google screen appears) ----------
async function auth() {
  need(CLIENT_ID && CLIENT_SECRET, 'set GOOGLE_PROTO_CLIENT_ID and GOOGLE_PROTO_CLIENT_SECRET')
  const verifier = b64url(randomBytes(32))
  const challenge = b64url(createHash('sha256').update(verifier).digest())
  const state = b64url(randomBytes(16))

  const server = createServer()
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const redirectUri = `http://127.0.0.1:${server.address().port}`

  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPE,
    access_type: 'offline', // -> refresh token, so later sends need no popup
    prompt: 'consent',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    state,
  })
  console.log('\nOpen this URL in the browser and sign in with the TEST Gmail account:\n')
  console.log(url.toString(), '\n')

  const code = await new Promise((resolve, reject) => {
    server.on('request', (req, res) => {
      const q = new URL(req.url, redirectUri).searchParams
      if (!q.get('code') && !q.get('error')) return res.end()
      res.end('MailPulse prototype: you can close this tab.')
      server.close()
      if (q.get('state') !== state) return reject(new Error('state mismatch'))
      if (q.get('error')) return reject(new Error(q.get('error')))
      resolve(q.get('code'))
    })
  })

  const tok = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  })
  need(tok.refresh_token, 'Google returned no refresh_token (remove the app at myaccount.google.com/permissions and retry)')
  writeFileSync(TOKEN_FILE, JSON.stringify({ refresh_token: tok.refresh_token, scope: tok.scope }, null, 2))
  console.log(`Saved refresh token to ${TOKEN_FILE}`)
  console.log(`Granted scope: ${tok.scope}`)
}

async function tokenRequest(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...params }),
  })
  const json = await r.json()
  if (!r.ok) throw new Error(`token endpoint: ${json.error} ${json.error_description || ''}`)
  return json
}

// ---------- 2. Silent token (what happens at Send time: no popup) ----------
async function accessToken() {
  need(existsSync(TOKEN_FILE), 'no saved token: run "auth" first')
  const { refresh_token } = JSON.parse(readFileSync(TOKEN_FILE, 'utf8'))
  const t0 = Date.now()
  const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token })
  return { token: tok.access_token, ms: Date.now() - t0, expiresIn: tok.expires_in }
}

// ---------- 3. MIME message for ONE recipient ----------
const encodeHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s).toString('base64')}?=`)
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n')
const htmlToText = (html) =>
  html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .trim()

export function buildMime({ to, subject, html, inReplyTo }) {
  const boundary = `mp_${randomBytes(12).toString('hex')}`
  const headers = [
    `To: ${to}`, // ONLY this recipient: Gmail API delivers to every address in the headers
    `Subject: ${encodeHeader(subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ]
  if (inReplyTo) headers.push(`In-Reply-To: ${inReplyTo}`, `References: ${inReplyTo}`)

  const part = (type, body) =>
    [
      `--${boundary}`,
      `Content-Type: ${type}; charset="UTF-8"`,
      'Content-Transfer-Encoding: base64',
      '',
      wrap76(Buffer.from(body, 'utf8').toString('base64')),
    ].join('\r\n')

  return [headers.join('\r\n'), '', part('text/plain', htmlToText(html)), part('text/html', html), `--${boundary}--`, ''].join(
    '\r\n',
  )
}

const SAMPLE_HTML = `<div dir="ltr">Hi,<br><br>
This is a <b>MailPulse group tracking prototype</b>. Formatting check:
<ul><li><i>italic</i>, <u>underline</u>, <span style="color:#1a73e8">blue text</span></li>
<li>A link: <a href="https://example.com">example.com</a></li></ul>
<table style="border-collapse:collapse"><tr><td style="border:1px solid #ccc;padding:4px">cell 1</td>
<td style="border:1px solid #ccc;padding:4px">cell 2</td></tr></table>
<br>Thanks,<br>--<br>Prototype signature</div>`

async function send(args) {
  const to = list(args.to).map((e) => ({ email: e, type: 'TO' }))
  const cc = list(args.cc).map((e) => ({ email: e, type: 'CC' }))
  const bcc = list(args.bcc).map((e) => ({ email: e, type: 'BCC' }))
  const recipients = [...to, ...cc, ...bcc]
  need(recipients.length, 'give at least one of --to --cc --bcc')
  need(recipients.length <= MAX_RECIPIENTS, `max ${MAX_RECIPIENTS} recipients`)

  const subject = args.subject || `MailPulse prototype ${new Date().toLocaleString()}`
  const baseHtml = args.html ? readFileSync(args.html, 'utf8') : SAMPLE_HTML
  const pixelBase = args['pixel-base']?.replace(/\/+$/, '')

  const { token, ms } = await accessToken()
  console.log(`Silent access token in ${ms} ms (no popup).`)

  const results = []
  for (const r of recipients) {
    // Per-recipient marker: proves each copy carries its own pixel.
    const id = randomBytes(6).toString('hex')
    const pixel = pixelBase
      ? `<img src="${pixelBase}/proto-${id}.gif" width="1" height="1" alt="" style="display:none">`
      : `<!-- mailpulse-proto ${id} ${r.type} -->`
    const raw = buildMime({ to: r.email, subject, html: baseHtml + pixel, inReplyTo: args['in-reply-to'] })

    const body = { raw: b64url(raw) }
    if (args['thread-id']) body.threadId = args['thread-id']
    const t0 = Date.now()
    const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json()
    results.push({
      recipient: r.email,
      type: r.type,
      marker: id,
      ok: res.ok,
      ms: Date.now() - t0,
      messageId: json.id,
      threadId: json.threadId,
      error: res.ok ? undefined : json.error?.message,
    })
  }
  console.table(results)
  console.log('\nNow check: recipients\' inboxes (formatting, "To" line), your Sent folder (N copies?),')
  console.log('and, if --pixel-base was given, the server log for one /proto-<marker>.gif hit per recipient.')
}

const [cmd, ...rest] = process.argv.slice(2)
const run = { auth, token: async () => console.log(await accessToken()), send: () => send(parseArgs(rest)) }[cmd]
if (!run) {
  console.log('Usage: gmail-send-prototype.mjs auth | token | send --to a,b --cc c --bcc d [--subject s] [--html f] [--pixel-base url] [--thread-id id --in-reply-to "<id>"]')
  process.exit(1)
}
run().catch((e) => {
  console.error(e.message)
  process.exit(1)
})
