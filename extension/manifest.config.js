import { defineManifest } from '@crxjs/vite-plugin'
import { loadEnv } from 'vite'

export default defineManifest(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  // Only the Gmail origin, the MailPulse API origin and the MailPulse dashboard origin are used.
  const apiOrigin = new URL(env.VITE_API_BASE_URL || 'http://localhost:5000').origin
  const dashboardOrigin = new URL(env.VITE_DASHBOARD_URL || 'http://localhost:5173').origin

  return {
    manifest_version: 3,
    name: 'MailPulse',
    version: '1.0.0',
    description: 'Open detection for emails you send from Gmail.',
    icons: {
      16: 'icon-16.png',
      32: 'icon-32.png',
      48: 'icon-48.png',
      128: 'icon-128.png',
    },
    action: {
      default_icon: {
        16: 'icon-16.png',
        32: 'icon-32.png',
        48: 'icon-48.png',
        128: 'icon-128.png',
      },
      default_popup: 'popup.html',
      default_title: 'MailPulse',
    },
    background: {
      service_worker: 'src/background/serviceWorker.js',
      type: 'module',
    },
    content_scripts: [
      {
        matches: ['https://mail.google.com/*'],
        js: ['src/content/gmail.js'],
        run_at: 'document_idle',
      },
      {
        // Signs the extension in when the user connects on the dashboard (onboarding flow).
        matches: [`${dashboardOrigin}/*`],
        js: ['src/content/dashboardBridge.js'],
        run_at: 'document_start',
      },
    ],
    permissions: ['storage', 'alarms', 'notifications'],
    host_permissions: ['https://mail.google.com/*', `${apiOrigin}/*`],
    web_accessible_resources: [
      {
        resources: [
          'mailpulse-logo.png',
          'mailpulse-logo-128.png',
          'mailpulse-icon.png',
          'mailpulse-mark.png',
          'icon-16.png',
          'icon-32.png',
          'icon-48.png',
          'icon-128.png',
        ],
        matches: ['https://mail.google.com/*'],
      },
    ],
  }
})
