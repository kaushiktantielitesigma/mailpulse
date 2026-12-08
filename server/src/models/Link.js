import mongoose from 'mongoose'
import { config } from '../config/env.js'

// One tracked link per unique URL in a sent email. The recipient only ever sees an opaque token.
const linkSchema = new mongoose.Schema(
  {
    trackingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tracking', required: true, index: true },
    // Per-recipient redirect token. Null on legacy single-token links shared across recipients.
    recipientTrackingId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'RecipientTracking',
      default: null,
      index: true,
    },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // SHA-256 of the raw link token. The raw token is never stored.
    tokenHash: { type: String, required: true },
    // Destination. Only http(s) URLs are ever stored (validated in the controller).
    url: { type: String, required: true, maxlength: 2048 },
    label: { type: String, default: '', maxlength: 200 },
    clickCount: { type: Number, default: 0 },
    firstClickedAt: { type: Date, default: null },
    lastClickedAt: { type: Date, default: null },
  },
  { timestamps: true },
)

linkSchema.index({ tokenHash: 1 }, { unique: true })
linkSchema.index({ trackingId: 1, url: 1, recipientTrackingId: 1 }, { unique: true })
linkSchema.index({ userId: 1, clickCount: -1 })
linkSchema.index({ createdAt: 1 }, { expireAfterSeconds: Math.round(config.retentionDays * 24 * 3600) })

export default mongoose.models.Link || mongoose.model('Link', linkSchema)
