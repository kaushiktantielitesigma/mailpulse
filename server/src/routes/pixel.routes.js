import { Router } from 'express'
import { PIXEL, pixel } from '../controllers/pixel.controller.js'
import { pixelLimiter } from '../middleware/rateLimit.js'
import { config } from '../config/env.js'

const router = Router()

// Mounted at /track  ->  final URL: GET /track/:token.gif
router.get('/:token.gif', pixelLimiter(config.pixelRateLimitPerMinute, PIXEL), pixel)

export default router
