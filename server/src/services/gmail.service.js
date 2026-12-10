import crypto from 'node:crypto'
import { config } from '../config/env.js'

// Two ways to send a group email, chosen by GMAIL_SEND_MODE:
//  - "normal": full Gmail scope (restricted: Google verification + yearly CASA audit for public use). Every copy
//    shows the real To / Cc, the sender's Sent folder keeps ONE clean email. Looks exactly like a normal send.
//  - "split": gmail.send only (sensitive scope, no audit). Each copy lists only its own recipient.
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send'
export const GMAIL_FULL_SCOPE = 'https://mail.google.com/'
const scopesFor = (mode) => ['openid', 'email', mode === 'split' ? GMAIL_SEND_SCOPE : GMAIL_FULL_SCOPE]

export class GmailError extends Error {
  constructor(code, message, status = 502) {
    super(message)
    this.code = code
    this.status = status
  }
}

export const gmailConfigured = () => !!(config.googleClientId && config.googleClientSecret)

/**
 * `prompt: 'consent'` always returns a fresh refresh token. Sign-in uses 'select_account' so returning users are not
 * asked again; Google then shows the consent screen only for scopes not granted yet.
 */
export function buildAuthUrl(state, { loginHint, prompt = 'consent' } = {}) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth')
  url.search = new URLSearchParams({
    client_id: config.googleClientId,
    redirect_uri: config.gmailRedirectUri,
    response_type: 'code',
    scope: scopesFor(config.gmailSendMode).join(' '),
    access_type: 'offline', // refresh token: later sends never show a Google screen
    prompt,
    include_granted_scopes: 'true',
    state,
    ...(loginHint ? { login_hint: loginHint } : {}),
  })
  return url.toString()
}

async function tokenRequest(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: config.googleClientId, client_secret: config.googleClientSecret, ...params }),
  })
  const json = await r.json().catch(() => ({}))
  if (!r.ok) {
    const revoked = json.error === 'invalid_grant'
    throw new GmailError(
      revoked ? 'GMAIL_NOT_CONNECTED' : 'GMAIL_TOKEN_FAILED',
      revoked ? 'Gmail permission was removed. Give it again from the MailPulse dashboard.' : 'Could not get a Gmail token',
      revoked ? 409 : 502,
    )
  }
  return json
}

/** Email claim of the id_token returned by Google's token endpoint (fetched over TLS from Google directly). */
function emailFromIdToken(idToken) {
  try {
    const payload = JSON.parse(Buffer.from(String(idToken).split('.')[1], 'base64url').toString('utf8'))
    if (payload.aud !== config.googleClientId || !payload.email || payload.email_verified === false) return null
    return String(payload.email).toLowerCase()
  } catch {
    return null
  }
}

/**
 * Authorization code -> { email, refreshToken, mode }. With `requireSend` (Give permission flow) it throws if no
 * sending scope or no refresh token came back. Without it (sign-in) the email alone is enough: `mode` is null when
 * the user unticked Gmail access, and `refreshToken` is null when Google did not issue a new one.
 */
export async function exchangeCode(code, { requireSend = true } = {}) {
  const tok = await tokenRequest({ grant_type: 'authorization_code', code, redirect_uri: config.gmailRedirectUri })
  const scopes = String(tok.scope || '').split(' ')
  const mode = scopes.includes(GMAIL_FULL_SCOPE) ? 'normal' : scopes.includes(GMAIL_SEND_SCOPE) ? 'split' : null
  if (!mode && requireSend) throw new GmailError('GMAIL_SCOPE_MISSING', 'Permission to send email was not granted', 400)
  const email = emailFromIdToken(tok.id_token)
  if (!email || (requireSend && !tok.refresh_token)) {
    throw new GmailError('GMAIL_TOKEN_FAILED', 'Google did not return the expected token', 502)
  }
  return { email, refreshToken: mode ? tok.refresh_token || null : null, mode }
}

// Access tokens live ~1h; keep them in memory per refresh token (hashed key, never logged).
const accessCache = new Map()
export async function accessTokenFor(refreshToken) {
  const k = crypto.createHash('sha256').update(refreshToken).digest('hex')
  const hit = accessCache.get(k)
  if (hit && hit.expiresAt > Date.now() + 60_000) return hit.token
  const tok = await tokenRequest({ grant_type: 'refresh_token', refresh_token: refreshToken })
  accessCache.set(k, { token: tok.access_token, expiresAt: Date.now() + (tok.expires_in ?? 3600) * 1000 })
  return tok.access_token
}

export async function revoke(refreshToken) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refreshToken)}`, { method: 'POST' }).catch(() => {})
}

// ---------- MIME ----------
const encodeHeader = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${Buffer.from(s, 'utf8').toString('base64')}?=`)
const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n')
const cleanHeader = (s) => String(s ?? '').replace(/[\r\n]+/g, ' ').trim()

export function htmlToText(html) {
  return String(html)
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** "Name <email>" with the name RFC 2047 encoded when needed. */
export function formatAddress(email, name) {
  const n = cleanHeader(name).replace(/["\\]/g, '')
  if (!n || n.toLowerCase() === email.toLowerCase()) return email
  return /^[\x20-\x7e]*$/.test(n) ? `"${n}" <${email}>` : `${encodeHeader(n)} <${email}>`
}

/**
 * MIME message. `to` / `cc` / `bcc` are header values (already formatted). In split mode only `to` is used:
 * the Gmail API delivers to every address in the headers.
 */
export function buildMime({ to, cc, bcc, from, subject, html, messageId, date }) {
  const boundary = `mp_${crypto.randomBytes(12).toString('hex')}`
  const part = (type, body) =>
    [`--${boundary}`, `Content-Type: ${type}; charset="UTF-8"`, 'Content-Transfer-Encoding: base64', '', wrap76(Buffer.from(body, 'utf8').toString('base64'))].join('\r\n')
  return [
    ...(from ? [`From: ${cleanHeader(from)}`] : []),
    ...(to ? [`To: ${cleanHeader(to)}`] : []),
    ...(cc ? [`Cc: ${cleanHeader(cc)}`] : []),
    ...(bcc ? [`Bcc: ${cleanHeader(bcc)}`] : []),
    `Subject: ${encodeHeader(cleanHeader(subject))}`,
    ...(date ? [`Date: ${date.toUTCString().replace('GMT', '+0000')}`] : []),
    ...(messageId ? [`Message-ID: ${messageId}`] : []),
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    part('text/plain', htmlToText(html)),
    part('text/html', html),
    `--${boundary}--`,
    '',
  ].join('\r\n')
}

/** Sends one raw message. Returns { id, threadId }. */
export async function sendRaw(accessToken, raw) {
  const r = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ raw: Buffer.from(raw, 'utf8').toString('base64url') }),
  })
  const json = await r.json().catch(() => ({}))
  if (!r.ok) throw new GmailError('GMAIL_SEND_FAILED', json.error?.message || `Gmail API error ${r.status}`, 502)
  return { id: json.id, threadId: json.threadId }
}

// ---------- full-scope helpers ("normal" mode): keep ONE clean copy in the sender's Sent folder ----------

async function gmailApi(accessToken, path, { method = 'GET', body } = {}) {
  const r = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/${path}`, {
    method,
    headers: { authorization: `Bearer ${accessToken}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (r.status === 204) return {}
  const json = await r.json().catch(() => ({}))
  if (!r.ok) throw new GmailError('GMAIL_API_FAILED', json.error?.message || `Gmail API error ${r.status}`, 502)
  return json
}

/** Ids of Sent messages with exactly this Message-ID header (never touches anything a recipient sent). */
export async function findByMessageId(accessToken, messageId) {
  const q = encodeURIComponent(`in:sent rfc822msgid:${messageId.replace(/^<|>$/g, '')}`)
  const json = await gmailApi(accessToken, `messages?q=${q}&includeSpamTrash=true&maxResults=100`)
  return (json.messages || []).map((m) => m.id)
}

export const deleteMessage = (accessToken, id) => gmailApi(accessToken, `messages/${id}`, { method: 'DELETE' })

/** Puts a message into the mailbox with the SENT label (no delivery). Returns { id, threadId }. */
export const insertSent = (accessToken, raw) =>
  gmailApi(accessToken, 'messages?internalDateSource=dateHeader', {
    method: 'POST',
    body: { raw: Buffer.from(raw, 'utf8').toString('base64url'), labelIds: ['SENT'] },
  })
