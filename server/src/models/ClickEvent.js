import mongoose from 'mongoose'
import { config } from '../config/env.js'

// Raw link clicks. Intentionally stores NO IP address or user agent (data minimization).
const clickEventSchema = new mongoose.Schema({
  linkId: { type: mongoose.Schema.Types.ObjectId, ref: 'Link', required: true },
  trackingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tracking', required: true, index: true },
  recipientTrackingId: { type: mongoose.Schema.Types.ObjectId, ref: 'RecipientTracking', default: null, index: true },
  occurredAt: { type: Date, required: true },
})

clickEventSchema.index({ occurredAt: 1 }, { expireAfterSeconds: Math.round(config.retentionDays * 24 * 3600) })

export default mongoose.models.ClickEvent || mongoose.model('ClickEvent', clickEventSchema)
