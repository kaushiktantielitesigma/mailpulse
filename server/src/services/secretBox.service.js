import crypto from 'node:crypto'
import { config } from '../config/env.js'

// AES-256-GCM for secrets at rest (Gmail refresh tokens). Format: v1.<iv>.<tag>.<ciphertext> (base64url).
function key() {
  if (/^[0-9a-f]{64}$/i.test(config.gmailTokenKey)) return Buffer.from(config.gmailTokenKey, 'hex')
  // Development fallback only (production requires GMAIL_TOKEN_KEY, checked at boot).
  return crypto.createHash('sha256').update(`gmail-token:${config.jwtSecret}`).digest()
}

export function seal(plain) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv)
  const data = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()])
  return ['v1', iv, cipher.getAuthTag(), data].map((x) => (typeof x === 'string' ? x : x.toString('base64url'))).join('.')
}

export function open(sealed) {
  const [v, iv, tag, data] = String(sealed || '').split('.')
  if (v !== 'v1' || !iv || !tag || !data) throw new Error('Invalid sealed value')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8')
}
