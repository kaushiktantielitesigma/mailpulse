import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { crx } from '@crxjs/vite-plugin'
import manifest from './manifest.config.js'

// Port 5174 so it does not clash with the dashboard (5173).
// Bind IPv4 + IPv6: on Windows Vite sometimes listens only on ::1, then Chrome’s
// service worker (localhost → 127.0.0.1) fails and Gmail shows an extension error.
export default defineConfig({
  plugins: [react(), crx({ manifest })],
  server: {
    port: 5174,
    strictPort: true,
    host: true,
    cors: true,
    hmr: { host: 'localhost', port: 5174 },
  },
})
