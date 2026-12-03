import { config } from './config/env.js'
import { connectDb } from './config/db.js'
import { createApp } from './app.js'
import { startTunnel } from './services/tunnel.service.js'

try {
  await connectDb(config.mongoUri)
  console.log('MongoDB connected')
} catch (err) {
  console.error(`Could not connect to MongoDB at ${config.mongoUri}: ${err.message}`)
  console.error('Start MongoDB locally or set MONGODB_URI (e.g. a MongoDB Atlas connection string).')
  process.exit(1)
}

createApp().listen(config.port, async () => {
  console.log(`MailPulse API on http://localhost:${config.port}`)

  if (config.useTunnel) {
    try {
      // The public URL is picked up automatically by new tracking pixels (no .env edit needed).
      config.apiBaseUrl = (await startTunnel(config.port)).replace(/\/+$/, '')
      console.log(`Public tunnel ready -> pixels use ${config.apiBaseUrl}/track/<token>.gif`)
    } catch (err) {
      console.error(`Tunnel failed: ${err.message}`)
      console.error('Pixels will use localhost and recipients will NOT register opens.')
    }
  }
  if (/localhost|127\.0\.0\.1/.test(config.apiBaseUrl)) {
    console.warn('WARNING: pixel base URL is localhost - recipients cannot reach it. Set USE_TUNNEL=true or API_BASE_URL.')
  }
})
