import rateLimit from 'express-rate-limit'

export function authLimiter(max) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: max,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many attempts, try again later' },
  })
}

// Public pixel endpoint: never reveal limiting to the recipient, just stop counting.
export function pixelLimiter(max, pixel) {
  return rateLimit({
    windowMs: 60 * 1000,
    limit: max,
    standardHeaders: false,
    legacyHeaders: false,
    handler: (_req, res) => {
      res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store' })
      res.status(200).end(pixel)
    },
  })
}
