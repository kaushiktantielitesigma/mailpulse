const num = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d)

export function loadConfig(env = process.env) {
  const config = {
    nodeEnv: env.NODE_ENV || 'development',
    port: num(env.PORT, 5000),
    mongoUri: env.MONGODB_URI || 'mongodb://127.0.0.1:27017/mailpulse',
    clientUrl: env.CLIENT_URL || 'http://localhost:5173',
    // Extra allowed CORS origins (comma separated), e.g. chrome-extension://<id>
    extraOrigins: (env.EXTENSION_ORIGINS || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    // PUBLIC base URL that recipients' mail clients can reach (https in production).
    apiBaseUrl: (env.API_BASE_URL || `http://localhost:${num(env.PORT, 5000)}`).replace(/\/+$/, ''),
    // Start a free Cloudflare quick tunnel on boot and use its URL for tracking pixels (local testing).
    useTunnel: env.USE_TUNNEL === 'true',
    // Optional: enables "Continue with Google" (identity only). Placeholder values count as unset.
    googleClientId:
      env.GOOGLE_CLIENT_ID && !env.GOOGLE_CLIENT_ID.startsWith('replace_with') ? env.GOOGLE_CLIENT_ID : '',
    jwtSecret: env.JWT_SECRET || 'dev-only-insecure-secret-change-me',
    jwtExpiresIn: env.JWT_EXPIRES_IN || '7d',
    // Gmail loads the tracking image by itself about 10–40s after delivery, before anyone opens
    // the email. Hits inside this window are not opens. A later load (the real open) still counts.
    ignoreOpensWithinSeconds: num(env.IGNORE_OPENS_WITHIN_SECONDS, 15),
    // Link scanners fetch links in the first few seconds. A person can still click after that.
    ignoreClicksWithinSeconds: num(env.IGNORE_CLICKS_WITHIN_SECONDS, 5),
    // Data retention: records/events are auto-deleted after this many days.
    retentionDays: num(env.RETENTION_DAYS, 365),
    pixelRateLimitPerMinute: num(env.PIXEL_RATE_LIMIT_PER_MINUTE, 600),
    authRateLimitPer15Min: num(env.AUTH_RATE_LIMIT_PER_15_MIN, 50),
  }

  if (config.nodeEnv === 'production') {
    if (config.jwtSecret.startsWith('dev-only') || config.jwtSecret.length < 32) {
      throw new Error('JWT_SECRET must be set to a long random value in production')
    }
    if (!config.apiBaseUrl.startsWith('https://')) {
      throw new Error('API_BASE_URL must use https in production')
    }
  }
  return config
}

export const config = loadConfig()
