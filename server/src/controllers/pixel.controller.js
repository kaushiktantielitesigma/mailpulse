import Tracking from '../models/Tracking.js'
import OpenEvent from '../models/OpenEvent.js'
import PixelHitEvent from '../models/PixelHitEvent.js'
import { config } from '../config/env.js'
import { TOKEN_FORMAT, hashTrackingToken } from '../services/token.service.js'
import {
  classifyPixelHit,
  hashRequestIp,
  reclassifyPendingHits,
} from '../services/openClassification.service.js'

// 1x1 transparent GIF
export const PIXEL = Buffer.from('R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=', 'base64')

export async function pixel(req, res) {
  res.set({
    'Content-Type': 'image/gif',
    'Content-Length': String(PIXEL.length),
    'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
    Pragma: 'no-cache',
    Expires: '0',
    'X-Content-Type-Options': 'nosniff',
    // Must be loadable cross-origin (webmail clients load it directly).
    'Cross-Origin-Resource-Policy': 'cross-origin',
  })

  try {
    const token = req.params.token
    if (!TOKEN_FORMAT.test(token)) return res.status(200).end(PIXEL)

    const tracking = await Tracking.findOne({ trackingTokenHash: hashTrackingToken(token) })
      .select('_id sentAt senderViewFrom senderViewUntil')
      .lean()

    // Unknown token -> same response, nothing revealed.
    if (tracking) {
      const now = new Date()
      const userAgent = String(req.get('user-agent') || '').slice(0, 512)
      const classified = classifyPixelHit({
        now,
        sentAt: tracking.sentAt,
        senderViewFrom: tracking.senderViewFrom,
        senderViewUntil: tracking.senderViewUntil,
        userAgent,
        ignoreOpensWithinSeconds: config.ignoreOpensWithinSeconds,
        ignoreProxyOpensWithinSeconds: config.ignoreProxyOpensWithinSeconds,
      })

      // Always preserve the raw hit (including early / sender-view / automated).
      const hit = await PixelHitEvent.create({
        trackingId: tracking._id,
        eventType: 'pixel_hit',
        classification: classified.classification,
        occurredAt: now,
        receivedAt: now,
        secondsAfterSend: classified.secondsAfterSend,
        userAgent,
        ipHash: hashRequestIp(req.ip),
        notificationSent: false,
      })

      await Tracking.updateOne({ _id: tracking._id }, { $inc: { pixelHitCount: 1 } })

      if (classified.countsAsOpen) {
        await OpenEvent.create({ trackingId: tracking._id, occurredAt: now, requestKind: 'pixel' })
        // Atomic: firstOpenedAt is set only once, never overwritten.
        await Tracking.updateOne(
          { _id: tracking._id, firstOpenedAt: null },
          { $set: { status: 'opened', firstOpenedAt: now } },
        )
        await Tracking.updateOne(
          { _id: tracking._id },
          { $inc: { openCount: 1 }, $set: { lastOpenedAt: now } },
        )
        // Idempotent marker on this raw event: counted toward open / notification pipeline.
        await PixelHitEvent.updateOne({ _id: hit._id }, { $set: { notificationSent: true } })
        // Earlier early-window hits stay stored; reclassify without duplicating rows.
        await reclassifyPendingHits(PixelHitEvent, tracking._id, hit._id)
      }
    }
  } catch (error) {
    // Never log the raw token.
    console.error('Pixel endpoint error:', error.message)
  }
  return res.status(200).end(PIXEL)
}
