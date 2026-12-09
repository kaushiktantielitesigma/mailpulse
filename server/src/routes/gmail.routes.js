import { Router } from 'express'
import { gmailCallback, gmailConnect, gmailDisconnect, gmailStatus } from '../controllers/gmail.controller.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()
router.get('/callback', gmailCallback) // Google redirect: no Bearer token, the signed state identifies the user
router.get('/status', requireAuth, gmailStatus)
router.post('/connect', requireAuth, gmailConnect)
router.delete('/connect', requireAuth, gmailDisconnect)

export default router
