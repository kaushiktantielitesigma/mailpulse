import bcrypt from 'bcryptjs'
import { z } from 'zod'
import User from '../models/User.js'
import { signToken } from '../middleware/auth.js'
import { config } from '../config/env.js'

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

/**
 * Optional "Continue with Google". Only the identity (email) is used - no Gmail mailbox scopes.
 * The ID token is verified with Google's tokeninfo endpoint and must be issued for OUR client id.
 */
export async function googleSignIn(req, res) {
  if (!config.googleClientId) {
    return res.status(501).json({ error: 'Google sign-in is not configured on this server' })
  }
  const { credential } = z.object({ credential: z.string().min(20).max(4000) }).parse(req.body)

  let info
  try {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`)
    if (!r.ok) return res.status(401).json({ error: 'Invalid Google credential' })
    info = await r.json()
  } catch {
    return res.status(502).json({ error: 'Could not verify the Google credential' })
  }

  const verified = info.email_verified === true || info.email_verified === 'true'
  if (info.aud !== config.googleClientId || !verified || !info.email) {
    return res.status(401).json({ error: 'Invalid Google credential' })
  }

  const email = String(info.email).toLowerCase()
  const user = (await User.findOne({ email })) || (await User.create({ email, passwordHash: null }))
  res.json(session(user))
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
