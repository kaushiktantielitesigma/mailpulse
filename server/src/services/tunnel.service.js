import fs from 'node:fs'
import { Tunnel, bin, install } from 'cloudflared'

/**
 * Starts a free Cloudflare "quick tunnel" (no account needed) to `port` and resolves with its
 * public https URL. Unlike ngrok's free plan it does NOT show a browser-warning page, so mail
 * clients / Gmail's image proxy can load the tracking pixel.
 * The URL changes every time the server restarts; pixels created afterwards use the new URL.
 */
export async function startTunnel(port) {
  if (!fs.existsSync(bin)) await install(bin)
  const tunnel = Tunnel.quick(`http://localhost:${port}`)
  const url = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for the tunnel URL')), 60_000)
    tunnel.once('url', (u) => {
      clearTimeout(timer)
      resolve(u)
    })
    tunnel.once('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
  })
  process.on('exit', () => tunnel.stop())
  return url
}
