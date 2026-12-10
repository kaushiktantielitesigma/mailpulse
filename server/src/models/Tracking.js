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
    // Qualifying / classified opens only (not raw pixel hits).
    openCount: { type: Number, default: 0 },
    // Every valid pixel request, including pending / sender_view / automated.
    pixelHitCount: { type: Number, default: 0 },
    clickCount: { type: Number, default: 0 },
    firstClickedAt: { type: Date, default: null },
    lastClickedAt: { type: Date, default: null },
    // Direct Gmail link to this sent message (saved by the extension from Gmail's own thread id).
    gmailLink: { type: String, default: '', maxlength: 300 },
    // While the sender reads their own sent email in Gmail, pixel hits inside [senderViewFrom, senderViewUntil]
    // are Gmail loading the image for the sender, not the recipient: they are ignored (not counted, no alert).
    senderViewFrom: { type: Date, default: null },
    senderViewUntil: { type: Date, default: null },
    // Group tracking: one Tracking per recipient of a group email, all sharing groupId.
    // Absent on single-recipient and older records, which keep working unchanged.
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'EmailGroup', default: null },
    recipientName: { type: String, default: '', maxlength: 200 },
    recipientType: { type: String, enum: ['TO', 'CC', 'BCC', null], default: null },
    // Gmail API id of the copy sent to this recipient.
    gmailMessageId: { type: String, default: '', maxlength: 32 },
    // Several recipients, but tracked as one email because Gmail sending permission was missing ('no_permission')
    // or granted for another Gmail account ('account_mismatch'). The dashboard shows a warning for it.
    groupFallback: { type: String, enum: ['no_permission', 'account_mismatch', null], default: null },
  },
  { timestamps: true },
)

trackingSchema.index({ trackingTokenHash: 1 }, { unique: true })
trackingSchema.index({ userId: 1, sentAt: -1 })
trackingSchema.index({ userId: 1, lastOpenedAt: -1 })
trackingSchema.index({ groupId: 1 })
// Retention: documents are deleted automatically.
trackingSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: Math.round(config.retentionDays * 24 * 3600) },
)

export default mongoose.models.Tracking || mongoose.model('Tracking', trackingSchema)
