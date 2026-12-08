import crypto from 'node:crypto'
import { config } from '../config/env.js'

export const CLASSIFICATIONS = Object.freeze({
  PENDING: 'pending',
  LIKELY_AUTOMATED: 'likely_automated',
  SENDER_VIEW: 'sender_view',
  OPEN_CANDIDATE: 'open_candidate',
  OPEN_DETECTED: 'open_detected',
  UNCERTAIN: 'uncertain',
})

// Security / link-scanner appliances.
const SCANNER_UA_PATTERNS = [
  /proofpoint/i,
  /mimecast/i,
  /barracuda/i,
  /messagelabs/i,
  /symantec/i,
  /forcepoint/i,
  /fireeye/i,
  /trend\s*micro/i,
  /microsoft\s*office|ms-office|outlook-iOS|Googlebot/i,
  /YahooMailProxy/i,
  /Spam/i,
  /scanner/i,
  /urldefense/i,
]

// Ancient / forged stacks commonly used by automated image fetchers (e.g. Edge/12 + Chrome/42).
const LEGACY_BOT_UA_PATTERNS = [
  /Edge\/12\b/i,
  /Chrome\/4[0-9]\./i,
  /Firefox\/1[0-2]\./i,
]

// Gmail/Apple (and similar) image proxies: same UA for inbox prefetch and a real open.
const IMAGE_PROXY_UA_PATTERNS = [
  /GoogleImageProxy/i,
  /ggpht\.com/i,
  /googleusercontent\.com/i,
  /YahooMailProxy/i,
  /via\s+ggpht/i,
]

/**
 * Coarse IP fingerprint for correlation only. Raw IPs are never stored.
 * @param {string | undefined} ip
 * @param {string} [secret]
 */
export function hashRequestIp(ip, secret = config.jwtSecret) {
  if (!ip || typeof ip !== 'string') return ''
  return crypto.createHash('sha256').update(`${secret}:pixel-ip:${ip}`).digest('hex').slice(0, 32)
}

/**
 * @param {string} [userAgent]
 * @returns {boolean}
 */
export function looksLikeKnownScanner(userAgent = '') {
  if (!userAgent) return false
  return SCANNER_UA_PATTERNS.some((re) => re.test(userAgent))
}

/**
 * @param {string} [userAgent]
 * @returns {boolean}
 */
export function looksLikeLegacyBotUa(userAgent = '') {
  if (!userAgent) return false
  return LEGACY_BOT_UA_PATTERNS.some((re) => re.test(userAgent))
}

/**
 * @param {string} [userAgent]
 * @returns {boolean}
 */
export function looksLikeImageProxy(userAgent = '') {
  if (!userAgent) return false
  return IMAGE_PROXY_UA_PATTERNS.some((re) => re.test(userAgent))
}

/**
 * Pure classification of one pixel hit. Does not write to the database.
 *
 * Competitor-style policy (order matters):
 * 1. Active Sender View window → sender_view (never a recipient open).
 * 2. Known scanner or legacy bot UA → likely_automated (not counted).
 * 3. Short delivery quiet window (proxy + non-proxy) → pending / uncertain, not counted.
 * 4. Otherwise → open_candidate promoted to open_detected (including GoogleImageProxy).
 *
 * Inbox often stays silent because Gmail loads the pixel when the thread is opened.
 * Scanners / Edge-bot UAs still blocked. Not proof of a human read.
 *
 * @param {{
 *   now: Date,
 *   sentAt: Date,
 *   senderViewFrom?: Date | null,
 *   senderViewUntil?: Date | null,
 *   userAgent?: string,
 *   ignoreOpensWithinSeconds?: number,
 *   ignoreProxyOpensWithinSeconds?: number,
 * }} input
 */
export function classifyPixelHit({
  now,
  sentAt,
  senderViewFrom = null,
  senderViewUntil = null,
  userAgent = '',
  ignoreOpensWithinSeconds = config.ignoreOpensWithinSeconds,
  ignoreProxyOpensWithinSeconds = config.ignoreProxyOpensWithinSeconds,
}) {
  const secondsAfterSend = Math.max(0, (now.getTime() - new Date(sentAt).getTime()) / 1000)
  const proxy = looksLikeImageProxy(userAgent)
  // Legacy bot UAs (Edge/12, Chrome/42) after proxy check: GoogleImageProxy embeds Firefox/11.
  const automated = looksLikeKnownScanner(userAgent) || (!proxy && looksLikeLegacyBotUa(userAgent))

  if (
    senderViewFrom &&
    senderViewUntil &&
    now >= new Date(senderViewFrom) &&
    now <= new Date(senderViewUntil)
  ) {
    return {
      classification: CLASSIFICATIONS.SENDER_VIEW,
      countsAsOpen: false,
      secondsAfterSend,
    }
  }

  if (automated) {
    return {
      classification: CLASSIFICATIONS.LIKELY_AUTOMATED,
      countsAsOpen: false,
      secondsAfterSend,
    }
  }

  // Short shared delivery window for proxy and non-proxy (competitor-style).
  const quietSeconds = proxy ? ignoreProxyOpensWithinSeconds : ignoreOpensWithinSeconds
  if (secondsAfterSend < quietSeconds) {
    return {
      classification: proxy ? CLASSIFICATIONS.UNCERTAIN : CLASSIFICATIONS.PENDING,
      countsAsOpen: false,
      secondsAfterSend,
    }
  }

  return {
    classification: CLASSIFICATIONS.OPEN_DETECTED,
    countsAsOpen: true,
    secondsAfterSend,
    via: CLASSIFICATIONS.OPEN_CANDIDATE,
  }
}

/**
 * When a later qualifying open is recorded, earlier pending hits stay stored but are
 * marked uncertain (prefetch vs human cannot be proven for those rows).
 * When recipientTrackingId is set, only that recipient's pending hits are reclassified.
 *
 * @param {import('mongoose').Model} PixelHitEvent
 * @param {import('mongoose').Types.ObjectId} trackingId
 * @param {import('mongoose').Types.ObjectId} exceptId
 * @param {import('mongoose').Types.ObjectId | null} [recipientTrackingId]
 */
export async function reclassifyPendingHits(PixelHitEvent, trackingId, exceptId, recipientTrackingId = undefined) {
  await PixelHitEvent.updateMany(
    {
      trackingId,
      classification: CLASSIFICATIONS.PENDING,
      ...(exceptId ? { _id: { $ne: exceptId } } : {}),
      ...(recipientTrackingId !== undefined ? { recipientTrackingId: recipientTrackingId || null } : {}),
    },
    { $set: { classification: CLASSIFICATIONS.UNCERTAIN } },
  )
}
