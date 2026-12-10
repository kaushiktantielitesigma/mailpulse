import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import User from '../models/User.js'
import { signToken } from '../middleware/auth.js'
import { config } from '../config/env.js'
import { buildAuthUrl, exchangeCode, gmailConfigured } from '../services/gmail.service.js'
import { applyGmailGrant } from '../services/gmailGrant.service.js'

const credentials = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(8, 'Password must be at least 8 characters').max(200),
})

const userDto = (user) => ({
  id: user._id,
  email: user.email,
  plan: user.plan,
  onboarded: !!user.onboardedAt,
})

const session = (user) => ({ token: signToken(user), user: userDto(user) })

export async function register(req, res) {
  const { email, password } = credentials.parse(req.body)
  if (await User.exists({ email })) {
    return res.status(409).json({ error: 'Email already registered' })
  }
  const passwordHash = await bcrypt.hash(password, 12)
  const user = await User.create({ email, passwordHash })
  res.status(201).json(session(user))
}

export async function login(req, res) {
  const { email, password } = credentials.parse(req.body)
  const user = await User.findOne({ email })
  // Google-only accounts have no password hash: they can never log in with a password.
  const ok = user?.passwordHash && (await bcrypt.compare(password, user.passwordHash))
  if (!ok) return res.status(401).json({ error: 'Invalid email or password' })
  res.json(session(user))
}

export const GOOGLE_LOGIN_PURPOSE = 'google-login'
const googleStartSchema = z.object({
  from: z.enum(['login', 'signup']).default('login'),
  // Random value kept by the dashboard tab; it only accepts a sign-in result carrying the same value (login CSRF).
  nonce: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
})

/**
 * "Continue with Google": one Google screen for the identity AND permission to send email (per-recipient tracking of
 * group emails). Unticking the Gmail permission still signs the user in; group emails are then tracked as a whole.
 */
export async function googleStart(req, res) {
  if (!gmailConfigured()) {
    return res.status(501).json({ error: 'Google sign-in is not configured on this server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)' })
  }
  const { from, nonce } = googleStartSchema.parse(req.body ?? {})
  const state = jwt.sign({ purpose: GOOGLE_LOGIN_PURPOSE, from, nonce }, config.jwtSecret, { expiresIn: '10m' })
  res.json({ url: buildAuthUrl(state, { prompt: 'select_account' }) })
}

/** Called by the shared Google redirect route once the state is verified as a sign-in. */
export async function googleLoginCallback(req, res, payload) {
  const back = (fields) =>
    res.redirect(`${config.clientUrl.replace(/\/+$/, '')}/auth/google#${new URLSearchParams({ ...fields, from: payload.from, nonce: payload.nonce })}`)
  const { code, error } = req.query
  if (error || !code) return back({ error: 'denied' })

  try {
    const grant = await exchangeCode(String(code), { requireSend: false })
    const user = (await User.findOne({ email: grant.email })) || (await User.create({ email: grant.email, passwordHash: null }))
    // No new refresh token (returning user): the one stored earlier keeps working.
    if (grant.mode && grant.refreshToken) {
      await applyGmailGrant(user, grant)
      await user.save()
    }
    // The JWT goes in the URL fragment: never sent to a server or written to access logs.
    return back({ token: signToken(user) })
  } catch (err) {
    console.error('Google sign-in failed:', err.message)
    return back({ error: 'failed' })
  }
}

const planSchema = z.object({ plan: z.string() })

/** Pricing page: "Start for free". Paid plans are not available yet. */
export async function selectPlan(req, res) {
  const { plan } = planSchema.parse(req.body)
  if (plan !== 'free') {
    return res.status(400).json({ error: 'This plan is not available yet. Choose the Free plan.' })
  }
  const user = await User.findByIdAndUpdate(
    req.user.id,
    { plan: 'free', onboardedAt: new Date() },
    { new: true },
  )
  if (!user) return res.status(401).json({ error: 'User no longer exists' })
  res.json({ user: userDto(user) })
}

export async function me(req, res) {
  const user = await User.findById(req.user.id)
  if (!user) return res.status(401).json({ error: 'User no longer exists' })
  res.json({ user: userDto(user) })
}
