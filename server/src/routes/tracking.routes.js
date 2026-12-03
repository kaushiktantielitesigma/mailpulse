import { Router } from 'express'
import {
  createTracking,
  deleteTracking,
  getActivity,
  getOverview,
  getStats,
  getTracking,
  getTrackingEvents,
  listTracking,
} from '../controllers/tracking.controller.js'
import { listContacts } from '../controllers/contacts.controller.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()
router.use(requireAuth) // every tracking route is private

router.post('/', createTracking)
router.get('/', listTracking)
// fixed paths first, so they are not captured by "/:id"
router.get('/stats', getStats)
router.get('/activity', getActivity)
router.get('/overview', getOverview)
router.get('/contacts', listContacts)
router.get('/:id', getTracking)
router.get('/:id/events', getTrackingEvents)
router.delete('/:id', deleteTracking)

export default router
