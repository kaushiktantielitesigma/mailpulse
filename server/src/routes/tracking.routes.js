import { Router } from 'express'
import {
  createTracking,
  deleteTracking,
  getActivity,
  getFeed,
  getInsights,
  getOverview,
  getStats,
  getTracking,
  getTrackingEvents,
  getTrackingLinks,
  listTracking,
  saveGmailLink,
  senderView,
} from '../controllers/tracking.controller.js'
import { listContacts } from '../controllers/contacts.controller.js'
import { getGroup, sendGroup } from '../controllers/group.controller.js'
import { requireAuth } from '../middleware/auth.js'

const router = Router()
router.use(requireAuth) // every tracking route is private

router.post('/', createTracking)
router.get('/', listTracking)
// fixed paths first, so they are not captured by "/:id"
router.get('/stats', getStats)
router.get('/activity', getActivity)
router.get('/overview', getOverview)
router.get('/feed', getFeed)
router.get('/insights', getInsights)
router.get('/contacts', listContacts)
router.post('/group/send', sendGroup)
router.get('/groups/:groupId', getGroup)
router.get('/:id', getTracking)
router.get('/:id/events', getTrackingEvents)
router.get('/:id/links', getTrackingLinks)
router.post('/:id/gmail-link', saveGmailLink)
router.post('/:id/sender-view', senderView)
router.delete('/:id', deleteTracking)

export default router
