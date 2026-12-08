import mongoose from 'mongoose'
import { config } from '../config/env.js'

// Raw pixel requests preserved for classification. Distinct from OpenEvent (qualifying opens only).
// userAgent / ipHash stay on this collection and are never exposed by the dashboard APIs.
const pixelHitEventSchema = new mongoose.Schema({
  trackingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tracking', required: true, index: true },
  // Set when the pixel token belongs to a RecipientTracking row (per-recipient sends).
  recipientTrackingId: { type: mongoose.Schema.Types.ObjectId, ref: 'RecipientTracking', default: null, index: true },
  eventType: { type: String, enum: ['pixel_hit'], default: 'pixel_hit' },
  classification: {
    type: String,
    enum: ['pending', 'likely_automated', 'sender_view', 'open_candidate', 'open_detected', 'uncertain'],
    required: true,
    index: true,
  },
  occurredAt: { type: Date, required: true },
  receivedAt: { type: Date, required: true },
  secondsAfterSend: { type: Number, required: true },
  userAgent: { type: String, default: '', maxlength: 512 },
  ipHash: { type: String, default: '', maxlength: 64 },
  notificationSent: { type: Boolean, default: false },
})

pixelHitEventSchema.index(
  { occurredAt: 1 },
  { expireAfterSeconds: Math.round(config.retentionDays * 24 * 3600) },
)

export default mongoose.models.PixelHitEvent || mongoose.model('PixelHitEvent', pixelHitEventSchema)
