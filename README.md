# MailPulse

Gmail email **open detection** MVP: React + Chrome MV3 extension, React dashboard, Node/Express API, MongoDB.
Implements `MailPulse_Cursor_Implementation_Brief.md`.

```
extension/   Chrome MV3 extension (Vite + @crxjs, React popup, Gmail content scripts)
server/      Express API + MongoDB (mongoose), tests with vitest
dashboard/   React web dashboard
```

## Setup

1. **MongoDB** must be running (local `mongod`, Docker `docker run -p 27017:27017 mongo`, or an Atlas URI in `server/.env`).
2. `npm install` (root, installs all workspaces)
3. `server/.env` already has dev defaults; see `server/.env.example` for everything configurable.

## Run (dev, auto-rebuild)

```
npm run dev            # API :5000 + dashboard :5173 + extension watcher (all three)
npm run dev:extension  # only the extension (rebuilds dist/ on every save)
```

Load the extension once: `chrome://extensions` -> Developer mode -> **Load unpacked** -> `extension/dist`.
Edits in `extension/src` rebuild automatically (popup hot-reloads; refresh Gmail for content-script changes).

## Test

```
npm test               # backend tests (uses an in-memory MongoDB, no setup needed)
```

## Onboarding flow

1. **Install the extension** → a *Connect Gmail* tab opens (`/getting-started`): what we need / what we store / you're in control, then create an account (or sign in; "Continue with Google" appears when `GOOGLE_CLIENT_ID` + `VITE_GOOGLE_CLIENT_ID` are set).
2. **Choose a plan** (`/pricing`): only **Free** is available; Pro/Team are shown as "planned".
3. **Start for free** → the plan is saved, the extension is signed in automatically (a content script on the dashboard origin passes the token, no second login), and you are redirected to **Gmail**, where a one-time welcome + *notification settings* modal appears.

The extension popup shows *Sign in required → Connect Gmail* until the account is connected.
Google sign-in uses identity only (email); MailPulse never requests access to read your mailbox.

### Google sign-in setup (Google Cloud)

1. Open <https://console.cloud.google.com/> → create/select a project.
2. **APIs & Services → OAuth consent screen**: User type *External*, set app name + support email, add yourself under *Test users* (while in Testing). Scopes: none needed beyond the defaults (`openid`, `email`, `profile`).
3. **APIs & Services → Credentials → Create credentials → OAuth client ID** → type **Web application**.
4. **Authorized JavaScript origins**: `http://localhost:5173` (and your production dashboard origin later). *Authorized redirect URIs* can stay empty (Google Identity Services button flow).
5. Copy the Client ID (`xxxx.apps.googleusercontent.com`) into **both**:
   - `server/.env` → `GOOGLE_CLIENT_ID=...`
   - `dashboard/.env` → `VITE_GOOGLE_CLIENT_ID=...`
6. Restart `npm run dev`. The "Continue with Google" button now appears on the Connect Gmail page. Placeholder values (`replace_with...`) keep it disabled.

### Per-recipient group tracking setup (Gmail API, `gmail.send`)

Lets MailPulse show *which* To / CC / BCC recipient opened a group email ("Yash opened", then "Priya opened").

1. Same Google project: **APIs & Services → Library → Gmail API → Enable**.
2. **OAuth consent screen → Scopes**: add `.../auth/gmail.send` (a *sensitive* scope: Google verification is needed before
   people outside *Test users* can use it; no paid security audit). Keep your test Gmail under *Test users* until then.
3. **Credentials →** the same *Web application* client → **Authorized redirect URIs**: `http://localhost:5000/api/gmail/callback`
   (production: `https://<api-domain>/api/gmail/callback`). Copy its **Client secret**.
4. `server/.env`: `GOOGLE_CLIENT_SECRET=...`, `GMAIL_OAUTH_REDIRECT_URI=<the URI above>`, and in production
   `GMAIL_TOKEN_KEY=<64 hex chars>` (encrypts stored refresh tokens).
5. Dashboard → **Settings → Gmail → Connect Gmail**, with the same Gmail account you send from.

How it works: when you press Send on an email with 2–20 recipients, the extension hands the body to the server, which sends
**one copy per recipient through the Gmail API**, each with its own tracking pixel and link tokens, then discards the
Gmail draft. Each copy shows only that recipient in *To* (so BCC stays private, and reply-all reaches only you), and your
Sent folder shows one email per recipient. Every recipient gets their own record, so opens, counts, first-open
notifications, Sender View and Sent-list marks all work per person.

Sent the normal way (one shared pixel, tracked as a whole) instead: replies and forwards, emails with attachments or
pasted images, more than 20 recipients, Gmail not connected, or a different Gmail account than the connected one.
`server/scripts/gmail-send-prototype.mjs` is a standalone script to try Gmail API sending on a test account.

## Features

**Inside Gmail**
- Per-email **MailPulse switch** next to *Send* (on/off for that email; default configurable).
- **✓ / ✓✓ marks** in the Gmail message list: ✓ = tracked, ✓✓ (green) = open detected (hover for open count / last open).
- **Floating MailPulse button** (bottom-left, Shadow-DOM isolated React widget): stats, latest activity, "Open dashboard", and a toast when a new open arrives while Gmail is open. Can be hidden from the widget or the popup.
- **Desktop notifications** (+ toolbar badge) when an open is detected and Gmail is not the focused tab.
- No promotional signature is ever added to your emails.

**Dashboard** (`http://localhost:5173`)
- Stat cards (tracked, opens, open rate, not opened), search, status filter, sort (newest / recently opened), pagination.
- Click an email for details: first/last open, open signals, **timeline**, delete record.
- **Latest activity** feed and a **Contacts** page (per-recipient emails sent, opens, last contacted, last open).
- **Link click tracking** (a "Pro" feature in the plan, free for everyone during early access): when you send, every web link in the email is replaced by a MailPulse redirect (`/l/<token>`). A click is recorded and the recipient is sent on to the original page. Shown in Latest activity (**Clicks** tab), Email tracking (**Clicked emails** tab + Clicks column), the email drawer (links with click counts), My performance (click-through rate, clicks per day, most clicked links), the Gmail widget and Chrome notifications ("have a link clicked" option).
- **Latest activity**, **Email tracking** and **My performance** have their own URLs (`/latest-activity[/opens|/clicks]`, `/email-tracking[/opened|/unopened|/clicked]`, `/my-performance`). In production, serve `index.html` for all these paths (SPA fallback).
- Multi-recipient emails: with Gmail connected (see *Per-recipient group tracking*), each recipient gets their own copy and record, so the UI says "Yash opened your email" and the email drawer lists every recipient with status, first/last open and count. Without it, one pixel cannot tell *who* opened, so the UI says "Your email to X +N was opened".

## Using it

1. Click the extension icon -> register / sign in.
2. In Gmail compose, a **MailPulse** checkbox appears next to *Send* (on/off per email).
3. Send. Open <http://localhost:5173> -> status is `Sent`, becomes `Open detected` when the pixel is requested.

**Recipients need a public HTTPS URL for the pixel.** With `USE_TUNNEL=true` (default in the local
`server/.env`) the API starts a free Cloudflare quick tunnel on boot and uses its URL for new pixels
automatically. The URL changes on every server restart, so emails sent before a restart will no longer
register opens. (ngrok's free plan does not work: its browser-warning page blocks mail image proxies.)
For production set `API_BASE_URL=https://your-api` and `USE_TUNNEL=false`.

### Link tracking: how it works and its limits

- The destination URL is stored **on the server** next to an opaque per-link token; `/l/<token>` never reads a URL from the request, so it cannot be used as an open redirect. Only `http(s)` links are tracked (`mailto:`, `tel:`, `javascript:`, anchors and links back to this server are left alone). Up to 30 links per email.
- **The tracked link host must stay reachable.** Rewritten links point at `API_BASE_URL` (the Cloudflare tunnel in dev). If the tunnel/server is down or the URL changes, recipients of *old* emails get a "link no longer available" page instead of the destination. Use a stable, permanent HTTPS domain in production before using link tracking for real mail.
- Clicks store only a timestamp and the link (no IP, no device). A click also marks the email as read, even if the image was blocked, but it is not added to the open count.
- Clicks are approximate: corporate scanners and link-preview bots often click links automatically. Clicks within a few seconds of sending, and duplicate hits on the same link within 3 seconds, are ignored. With several recipients we cannot tell who clicked.
- Recipients see the MailPulse URL when hovering a link (the visible link text is unchanged). Turn the per-email MailPulse switch off to send an email without any tracking.

## Production notes

- `NODE_ENV=production` requires a strong `JWT_SECRET` and an `https://` `API_BASE_URL`.
- Build the extension/dashboard with `VITE_API_BASE_URL=https://your-api` (`npm run build`).
- Set `CLIENT_URL` to the dashboard origin (CORS allowlist; no wildcard).
- Retention: records/events auto-delete after `RETENTION_DAYS` (default 365). Publish a privacy policy and disclose tracking.

## Accuracy

"Open detected" = a qualifying tracking-image request after Sender View, scanner/legacy-bot filters,
and a **short** delivery quiet window (`IGNORE_OPENS_WITHIN_SECONDS` /
`IGNORE_PROXY_OPENS_WITHIN_SECONDS`, default **5s**). It is **not** proof a human read the email.

Raw pixel hits are always stored and classified. Only `open_detected` updates `openCount` /
`firstOpenedAt` and drives open notifications / Gmail ✓✓ marks. Gmail often loads the pixel when
the thread is opened (so inbox-only stays quiet); named scanners and legacy bot UAs are still
ignored. A long proxy mute is intentionally avoided so immediate opens can notify like typical
tracking tools — at the cost of occasional false opens if something fetches the image without a
manual open.

**CC / multiple recipients:** one shared pixel cannot tell *which* To/Cc address opened. With per-recipient
group tracking each person gets their own copy and pixel, so notifications name the person. Without it, they
say someone among the recipients may have opened, not a specific person.
