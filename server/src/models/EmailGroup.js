import mongoose from 'mongoose'
import { config } from '../config/env.js'

// One compose window sent to several recipients. Each recipient has its own Tracking (groupId -> this).
const emailGroupSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    subject: { type: String, default: '', maxlength: 998 },
    sentAt: { type: Date, required: true },
    recipientCount: { type: Number, required: true },
  },
  { timestamps: true },
)

emailGroupSchema.index({ userId: 1, sentAt: -1 })
emailGroupSchema.index({ createdAt: 1 }, { expireAfterSeconds: Math.round(config.retentionDays * 24 * 3600) })

export default mongoose.models.EmailGroup || mongoose.model('EmailGroup', emailGroupSchema)
