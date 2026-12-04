import { Router } from 'express'
import rateLimit from 'express-rate-limit'
import { clickRedirect, sendGone } from '../controllers/click.controller.js'
import { config } from '../config/env.js'

const router = Router()

// Mounted at /l  ->  final URL: GET /l/:token
const limiter = rateLimit({
  windowMs: 60 * 1000,
  limit: config.pixelRateLimitPerMinute,
  standardHeaders: false,
  legacyHeaders: false,
  handler: (_req, res) => sendGone(res, 429),
})
router.get('/:token', limiter, clickRedirect)

export default router
