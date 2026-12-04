import Tracking from '../models/Tracking.js'
import OpenEvent from '../models/OpenEvent.js'
import { config } from '../config/env.js'
import { TOKEN_FORMAT, hashTrackingToken } from '../services/token.service.js'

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
      const tooSoon = now - tracking.sentAt < config.ignoreOpensWithinSeconds * 1000
      // The sender is reading their own sent email in Gmail: that load is not an open by the recipient.
      const senderReading =
        !!tracking.senderViewFrom && !!tracking.senderViewUntil && now >= tracking.senderViewFrom && now <= tracking.senderViewUntil
      if (!tooSoon && !senderReading) {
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
      }
    }
  } catch (error) {
    // Never log the raw token.
    console.error('Pixel endpoint error:', error.message)
  }
  return res.status(200).end(PIXEL)
}
