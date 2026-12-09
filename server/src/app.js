import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { config } from './config/env.js'
import authRoutes from './routes/auth.routes.js'
import trackingRoutes from './routes/tracking.routes.js'
import pixelRoutes from './routes/pixel.routes.js'
import clickRoutes from './routes/click.routes.js'
import gmailRoutes from './routes/gmail.routes.js'
import { errorHandler, notFound } from './middleware/error.js'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  // Behind a proxy/tunnel (production or USE_TUNNEL), trust one hop so req.ip is the real client.
  if (config.nodeEnv === 'production' || config.useTunnel) app.set('trust proxy', 1)

  app.use(helmet())

  // Public pixel: no CORS, no auth, no body parsing.
  app.use('/track', pixelRoutes)
  // Public tracked-link redirect: token only, no CORS, no auth.
  app.use('/l', clickRoutes)

  // Private API: explicit CORS allowlist (Bearer tokens, no cookies, no wildcard).
  const allowed = new Set([config.clientUrl, ...config.extraOrigins])
  // Local Vite may open as localhost OR 127.0.0.1; treat them as the same origin in development.
  if (config.nodeEnv !== 'production') {
    for (const o of [...allowed]) {
      if (o.includes('localhost')) allowed.add(o.replace('localhost', '127.0.0.1'))
      if (o.includes('127.0.0.1')) allowed.add(o.replace('127.0.0.1', 'localhost'))
    }
  }
  const apiCors = cors({
    origin(origin, cb) {
      // No Origin header (curl, server-to-server) or chrome-extension pages with host permissions
      if (!origin || allowed.has(origin)) return cb(null, true)
      cb(null, false)
    },
  })
  // A group send carries the whole email body (html), so it gets a larger limit than the rest of the API.
  app.use('/api/tracking/group/send', apiCors, express.json({ limit: '3mb' }))
  app.use('/api', apiCors, express.json({ limit: '150kb' })) // a send can carry up to 30 links of up to 2 kB each
  app.use('/api/auth', authRoutes)
  app.use('/api/tracking', trackingRoutes)
  app.use('/api/gmail', gmailRoutes)

  app.get('/health', (_req, res) => res.json({ ok: true }))

  app.use(notFound)
  app.use(errorHandler)
  return app
}
