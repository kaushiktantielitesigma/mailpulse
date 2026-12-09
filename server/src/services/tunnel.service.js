import fs from 'node:fs'
import { Tunnel, bin, install } from 'cloudflared'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

function openTunnel(port) {
  const tunnel = Tunnel.quick(`http://localhost:${port}`)
  const url = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for the tunnel URL')), 60_000)
    tunnel.once('url', (u) => {
      clearTimeout(timer)
      resolve(u)
    })
    tunnel.once('error', (e) => {
      clearTimeout(timer)
      try { tunnel.stop() } catch { /* already dead */ }
      reject(e)
    })
  })
  return { tunnel, url }
}

/**
 * Starts a free Cloudflare "quick tunnel" (no account needed) to `port` and resolves with its
 * public https URL. Unlike ngrok's free plan it does NOT show a browser-warning page, so mail
 * clients / Gmail's image proxy can load the tracking pixel.
 * The URL changes every time the server restarts; pixels created afterwards use the new URL.
 *
 * On Windows, spawning cloudflared.exe can fail with EBUSY while the file is still locked
 * (right after the first download, while antivirus scans it). We retry a few times.
 */
export async function startTunnel(port) {
  if (!fs.existsSync(bin)) {
    console.log('Downloading cloudflared (first run only)...')
    await install(bin)
    await sleep(3000) // let antivirus finish scanning the new .exe
  }

  const attempts = 6
  let reinstalled = false
  for (let i = 1; ; i++) {
    try {
      // Tunnel.quick() can throw synchronously (spawn UNKNOWN), so it must be inside the try
      const { tunnel, url } = openTunnel(port)
      const u = await url
      const stop = () => { try { tunnel.stop() } catch { /* ignore */ } }
      process.once('exit', stop)
      // nodemon / node --watch restart and Ctrl+C: don't leave an orphan cloudflared.exe behind
      for (const sig of ['SIGINT', 'SIGTERM', 'SIGUSR2']) {
        process.once(sig, () => { stop(); process.exit(0) })
      }
      return u
    } catch (err) {
      const msg = `${err?.code || ''} ${err?.message || ''}`
      // spawn UNKNOWN / EFTYPE / ENOENT / EACCES = the .exe is corrupt (half download), missing,
      // or blocked. Delete it and download a fresh copy once.
      if (!reinstalled && /UNKNOWN|EFTYPE|ENOENT|EACCES|ENOEXEC/.test(msg) && !process.env.CLOUDFLARED_BIN) {
        reinstalled = true
        console.warn(`Tunnel: cloudflared.exe failed to start (${err.message}), re-downloading...`)
        try { fs.rmSync(bin, { force: true }) } catch { /* locked: install will report it */ }
        await install(bin)
        await sleep(3000)
        continue
      }
      const busy = /EBUSY/.test(msg)
      if (!busy || i >= attempts) {
        if (/UNKNOWN|EFTYPE|EACCES|ENOEXEC/.test(msg)) {
          err.message += ` (Windows refused to run ${bin}: likely blocked by antivirus / Smart App Control. Allow it, or install cloudflared yourself and set CLOUDFLARED_BIN=<path to cloudflared.exe> in server/.env)`
        }
        if (busy) {
          err.message += ` (cloudflared.exe at ${bin} is locked: close other running servers / cloudflared.exe in Task Manager, or add an antivirus exclusion)`
        }
        throw err
      }
      console.warn(`Tunnel: cloudflared.exe is busy, retrying (${i}/${attempts - 1})...`)
      await sleep(2000 * i)
    }
  }
}
