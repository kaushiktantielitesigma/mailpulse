import crypto from 'node:crypto'

/** Opaque, cryptographically random token (43 chars, base64url). */
export function createTrackingToken() {
  return crypto.randomBytes(32).toString('base64url')
}

/** Only this hash is stored in the database. */
export function hashTrackingToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export const TOKEN_FORMAT = /^[A-Za-z0-9_-]{30,100}$/
