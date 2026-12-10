import jwt from 'jsonwebtoken'
import User from '../models/User.js'
import { config } from '../config/env.js'
import { open } from '../services/secretBox.service.js'
import { GmailError, buildAuthUrl, exchangeCode, gmailConfigured, revoke } from '../services/gmail.service.js'
import { EMPTY_GMAIL_SEND, applyGmailGrant } from '../services/gmailGrant.service.js'
import { GOOGLE_LOGIN_PURPOSE, googleLoginCallback } from './auth.controller.js'

const STATE_PURPOSE = 'gmail-connect'
const DEFAULT_RETURN = '/email-tracking'
// Dashboard path to come back to after the Google screen. Same-origin paths only (no "//host").
const safeReturn = (v) => (typeof v === 'string' && v.length <= 300 && /^\/(?!\/)[^\s\\]*$/.test(v) ? v : DEFAULT_RETURN)
const returnUrl = (path, query) => {
  const base = `${config.clientUrl.replace(/\/+$/, '')}${safeReturn(path)}`
  return `${base}${base.includes('?') ? '&' : '?'}${new URLSearchParams(query)}`
}

/** Is a Gmail account connected for per-recipient group tracking? Never returns the token. */
export async function gmailStatus(req, res) {
  const user = await User.findById(req.user.id).select('gmailSend').lean()
  const g = user?.gmailSend
  const connected = !!(g?.email && g?.refreshTokenEnc)
  const mode = connected ? g.mode || 'split' : null // connections made before modes existed were gmail.send only
  res.json({
    configured: gmailConfigured(),
    connected,
    email: connected ? g.email : null,
    connectedAt: connected ? g.connectedAt : null,
    mode,
    serverMode: config.gmailSendMode,
    // Connected with less than the server now asks for: reconnect to get normal-looking group emails.
    needsReconnect: connected && mode !== config.gmailSendMode && config.gmailSendMode === 'normal',
  })
}

/**
 * "Give permission": returns the Google consent URL for a signed-in user who did not allow Gmail sending at sign-in.
 * The state is a short-lived signed token bound to this MailPulse user and the page to return to.
 */
export async function gmailConnect(req, res) {
  if (!gmailConfigured()) return res.status(501).json({ error: 'Group tracking is not configured on this server', code: 'GMAIL_NOT_CONFIGURED' })
  const returnTo = safeReturn(req.body?.returnTo)
  const state = jwt.sign({ sub: req.user.id, purpose: STATE_PURPOSE, returnTo }, config.jwtSecret, { expiresIn: '10m' })
  const hint = typeof req.body?.email === 'string' && /^[^\s@]+@[^\s@]+$/.test(req.body.email) ? req.body.email : undefined
  res.json({ url: buildAuthUrl(state, { loginHint: hint }) })
}

/**
 * Google redirects the browser here after consent, for both "Continue with Google" and "Give permission".
 * Public route: the signed state says which flow it is and, for "Give permission", which user.
 */
export async function gmailCallback(req, res) {
  const { code, state, error } = req.query
  let payload
  try {
    payload = jwt.verify(String(state || ''), config.jwtSecret)
  } catch {
    payload = null
  }
  if (payload?.purpose === GOOGLE_LOGIN_PURPOSE) return googleLoginCallback(req, res, payload)
  if (payload?.purpose !== STATE_PURPOSE) return res.redirect(returnUrl(DEFAULT_RETURN, { gmail: 'error', reason: 'expired' }))

  const back = (query) => res.redirect(returnUrl(payload.returnTo, query))
  if (error || !code) return back({ gmail: 'error', reason: 'denied' })

  try {
    const grant = await exchangeCode(String(code))
    const user = await User.findById(payload.sub).select('gmailSend')
    if (!user) return back({ gmail: 'error', reason: 'account' })
    await applyGmailGrant(user, grant)
    await user.save()
    return back({ gmail: 'connected' })
  } catch (err) {
    const reason = err instanceof GmailError && err.code === 'GMAIL_SCOPE_MISSING' ? 'scope' : 'failed'
    console.error('Gmail connect failed:', err.message)
    return back({ gmail: 'error', reason })
  }
}

export async function gmailDisconnect(req, res) {
  const user = await User.findById(req.user.id).select('gmailSend')
  if (user?.gmailSend?.refreshTokenEnc) {
    try {
      await revoke(open(user.gmailSend.refreshTokenEnc))
    } catch {
      /* already unusable */
    }
  }
  await User.updateOne({ _id: req.user.id }, { $set: { gmailSend: EMPTY_GMAIL_SEND } })
  res.status(204).end()
}
