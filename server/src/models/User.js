import mongoose from 'mongoose'

const userSchema = new mongoose.Schema(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true, maxlength: 254 },
    // null for accounts created through Google sign-in (they have no password).
    passwordHash: { type: String, default: null },
    // Onboarding: the plan the user picked on the pricing page (only "free" exists for now).
    plan: { type: String, enum: ['free'], default: null },
    onboardedAt: { type: Date, default: null },
  },
  { timestamps: true },
)

export default mongoose.models.User || mongoose.model('User', userSchema)
