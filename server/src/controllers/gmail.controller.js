import jwt from 'jsonwebtoken'
import User from '../models/User.js'
import { config } from '../config/env.js'
import { seal, open } from '../services/secretBox.service.js'
import { GmailError, buildAuthUrl, exchangeCode, gmailConfigured, revoke } from '../services/gmail.service.js'

const STATE_PURPOSE = 'gmail-connect'
const settingsUrl = (query) => `${config.clientUrl.replace(/\/+$/, '')}/settings/gmail?${new URLSearchParams(query)}`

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

/** Returns the Google consent URL. The state is a short-lived signed token bound to this MailPulse user. */
export async function gmailConnect(req, res) {
  if (!gmailConfigured()) return res.status(501).json({ error: 'Group tracking is not configured on this server', code: 'GMAIL_NOT_CONFIGURED' })
  const state = jwt.sign({ sub: req.user.id, purpose: STATE_PURPOSE }, config.jwtSecret, { expiresIn: '10m' })
  const hint = typeof req.body?.email === 'string' && /^[^\s@]+@[^\s@]+$/.test(req.body.email) ? req.body.email : undefined
  res.json({ url: buildAuthUrl(state, hint) })
}

/** Google redirects the browser here after consent. Public route: the signed state identifies the user. */
export async function gmailCallback(req, res) {
  const { code, state, error } = req.query
  let userId
  try {
    const payload = jwt.verify(String(state || ''), config.jwtSecret)
    if (payload.purpose !== STATE_PURPOSE) throw new Error('bad purpose')
    userId = payload.sub
  } catch {
    return res.redirect(settingsUrl({ gmail: 'error', reason: 'expired' }))
  }
  if (error || !code) return res.redirect(settingsUrl({ gmail: 'error', reason: 'denied' }))

  try {
    const { email, refreshToken, mode } = await exchangeCode(String(code))
    const user = await User.findById(userId).select('gmailSend')
    if (!user) return res.redirect(settingsUrl({ gmail: 'error', reason: 'account' }))
    const previous = user.gmailSend?.refreshTokenEnc
    user.gmailSend = { email, refreshTokenEnc: seal(refreshToken), connectedAt: new Date(), mode }
    await user.save()
    if (previous) {
      try {
        const old = open(previous)
        if (old !== refreshToken) await revoke(old)
      } catch {
        /* unreadable old token: nothing to revoke */
      }
    }
    return res.redirect(settingsUrl({ gmail: 'connected' }))
  } catch (err) {
    const reason = err instanceof GmailError && err.code === 'GMAIL_SCOPE_MISSING' ? 'scope' : 'failed'
    console.error('Gmail connect failed:', err.message)
    return res.redirect(settingsUrl({ gmail: 'error', reason }))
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
  await User.updateOne({ _id: req.user.id }, { $set: { gmailSend: { email: null, refreshTokenEnc: null, connectedAt: null, mode: null } } })
  res.status(204).end()
}
