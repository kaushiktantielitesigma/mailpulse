import { Router } from 'express'
import { googleSignIn, login, me, register, selectPlan } from '../controllers/auth.controller.js'
import { requireAuth } from '../middleware/auth.js'
import { authLimiter } from '../middleware/rateLimit.js'
import { config } from '../config/env.js'

const router = Router()
const limiter = authLimiter(config.authRateLimitPer15Min)

router.post('/register', limiter, register)
router.post('/login', limiter, login)
router.post('/google', limiter, googleSignIn)
router.get('/me', requireAuth, me)
router.post('/plan', requireAuth, selectPlan)

export default router
