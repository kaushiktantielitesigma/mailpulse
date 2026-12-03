import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { config } from './config/env.js'
import authRoutes from './routes/auth.routes.js'
import trackingRoutes from './routes/tracking.routes.js'
import pixelRoutes from './routes/pixel.routes.js'
import { errorHandler, notFound } from './middleware/error.js'

export function createApp() {
  const app = express()
  app.disable('x-powered-by')
  // Behind a proxy/tunnel (production or USE_TUNNEL), trust one hop so req.ip is the real client.
  if (config.nodeEnv === 'production' || config.useTunnel) app.set('trust proxy', 1)

  app.use(helmet())

  // Public pixel: no CORS, no auth, no body parsing.
  app.use('/track', pixelRoutes)

  // Private API: explicit CORS allowlist (Bearer tokens, no cookies, no wildcard).
  const allowed = new Set([config.clientUrl, ...config.extraOrigins])
  app.use(
    '/api',
    cors({
      origin(origin, cb) {
        // No Origin header (curl, server-to-server) or chrome-extension pages with host permissions
        if (!origin || allowed.has(origin)) return cb(null, true)
        cb(null, false)
      },
    }),
    express.json({ limit: '20kb' }),
  )
  app.use('/api/auth', authRoutes)
  app.use('/api/tracking', trackingRoutes)

  app.get('/health', (_req, res) => res.json({ ok: true }))

  app.use(notFound)
  app.use(errorHandler)
  return app
}
