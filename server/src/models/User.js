import mongoose from 'mongoose'

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    // null for accounts created through Google sign-in (they have no password).
    passwordHash: { type: String, default: null },
    // Onboarding: the plan the user picked on the pricing page (only "free" exists for now).
    plan: { type: String, enum: ['free'], default: null },
    onboardedAt: { type: Date, default: null },
    // Group tracking: the Gmail account connected with the gmail.send scope. The refresh token is stored
    // AES-256-GCM encrypted and never returned by the API.
    gmailSend: {
      email: { type: String, default: null, lowercase: true, trim: true, maxlength: 254 },
      refreshTokenEnc: { type: String, default: null },
      connectedAt: { type: Date, default: null },
      // What the granted scope allows: 'normal' (full Gmail) or 'split' (gmail.send only).
      mode: { type: String, enum: ['normal', 'split', null], default: null },
    },
  },
  { timestamps: true },
)

export default mongoose.models.User || mongoose.model('User', userSchema)
