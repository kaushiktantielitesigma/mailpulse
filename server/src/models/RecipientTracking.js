import mongoose from 'mongoose'
import { config } from '../config/env.js'

// One row per delivery target on a tracked email. Pixel/link tokens are unique per recipient.
const recipientTrackingSchema = new mongoose.Schema(
  {
    emailTrackingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tracking',
      required: true,
      index: true,
    },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    recipientEmail: { type: String, required: true, lowercase: true, trim: true, maxlength: 254 },
    recipientType: { type: String, enum: ['to', 'cc', 'bcc'], default: 'to' },
    // SHA-256 of the opaque pixel token. Raw token is never stored.
    pixelTokenHash: { type: String, required: true },
    status: { type: String, enum: ['sent', 'opened'], default: 'sent' },
    firstOpenedAt: { type: Date, default: null },
    lastOpenedAt: { type: Date, default: null },
    openCount: { type: Number, default: 0 },
    pixelHitCount: { type: Number, default: 0 },
    clickCount: { type: Number, default: 0 },
    firstClickedAt: { type: Date, default: null },
    lastClickedAt: { type: Date, default: null },
    // Atomic first-open / first-click notification markers (server-side dedupe).
    firstOpenNotified: { type: Boolean, default: false },
    firstClickNotified: { type: Boolean, default: false },
  },
  { timestamps: true },
)

recipientTrackingSchema.index({ pixelTokenHash: 1 }, { unique: true })
recipientTrackingSchema.index({ emailTrackingId: 1, recipientEmail: 1 }, { unique: true })
recipientTrackingSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: Math.round(config.retentionDays * 24 * 3600) },
)

export default mongoose.models.RecipientTracking || mongoose.model('RecipientTracking', recipientTrackingSchema)
