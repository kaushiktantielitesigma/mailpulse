import mongoose from 'mongoose'
import { config } from '../config/env.js'

// Raw pixel requests. Intentionally stores NO IP address or user agent (data minimization).
const openEventSchema = new mongoose.Schema({
  trackingId: { type: mongoose.Schema.Types.ObjectId, ref: 'Tracking', required: true, index: true },
  recipientTrackingId: { type: mongoose.Schema.Types.ObjectId, ref: 'RecipientTracking', default: null, index: true },
  occurredAt: { type: Date, required: true },
  requestKind: { type: String, enum: ['pixel'], default: 'pixel' },
})

openEventSchema.index(
  { occurredAt: 1 },
  { expireAfterSeconds: Math.round(config.retentionDays * 24 * 3600) },
)

export default mongoose.models.OpenEvent || mongoose.model('OpenEvent', openEventSchema)
