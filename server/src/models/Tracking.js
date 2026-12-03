import mongoose from 'mongoose'
import { config } from '../config/env.js'

const trackingSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // SHA-256 of the raw token. The raw token is never stored.
    trackingTokenHash: { type: String, required: true },
    recipient: { type: String, default: '', maxlength: 2000 },
    subject: { type: String, default: '', maxlength: 998 },
    status: { type: String, enum: ['sent', 'opened'], default: 'sent' },
    sentAt: { type: Date, required: true },
    firstOpenedAt: { type: Date, default: null },
    lastOpenedAt: { type: Date, default: null },
    openCount: { type: Number, default: 0 },
  },
  { timestamps: true },
)

trackingSchema.index({ trackingTokenHash: 1 }, { unique: true })
trackingSchema.index({ userId: 1, sentAt: -1 })
trackingSchema.index({ userId: 1, lastOpenedAt: -1 })
// Retention: documents are deleted automatically.
trackingSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: Math.round(config.retentionDays * 24 * 3600) },
)

export default mongoose.models.Tracking || mongoose.model('Tracking', trackingSchema)
