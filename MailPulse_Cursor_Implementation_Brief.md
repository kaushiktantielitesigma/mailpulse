# MailPulse --- Cursor Implementation Brief

**Goal:** Build a Gmail email-open tracking MVP using React, Chrome
Extension Manifest V3, Node.js, Express, and MongoDB.

**Core requirement:** The sender's extension automatically inserts a
unique invisible tracking pixel into the outgoing email's HTML body
before Gmail sends it. The recipient does not need MailPulse or any
extension. When the recipient's email client loads the pixel, the
backend records an open signal against that exact email.

> Product wording must be **"Open detected"**, not "Read". A pixel
> request is not proof that a human clicked or read the email.

## 1. Expected user flow

1.  Sender signs in to MailPulse extension.
2.  Sender composes an email in Gmail and enables tracking.
3.  Before Gmail sends, the extension asks the backend to create a
    tracking record and obtain a unique token.
4.  The extension inserts an invisible image into that compose window's
    HTML body.
5.  Gmail sends the email normally, including the image tag.
6.  Recipient opens the email. If their email client loads remote
    images, it requests the pixel URL.
7.  Backend matches the unique token and updates only that email's
    record.
8.  Sender's dashboard changes from `Sent` to `Open detected` and shows
    the first detected timestamp.

**Never mark an email as opened merely because it was sent.**

## 2. How the tracking pixel works

The extension adds an image similar to this to the outgoing HTML:

``` html
<img
  src="https://YOUR_API_DOMAIN/track/OPAQUE_RANDOM_TOKEN.gif"
  width="1"
  height="1"
  alt=""
  style="display:block;width:1px;height:1px;border:0;opacity:0;"
/>
```

The URL must use HTTPS in production. Use a cryptographically random
opaque token. Do not put sender email, recipient email, subject, or
other personal information in the URL.

The recipient does not need the extension. The image is part of the
email itself.

### Accuracy limitations

A pixel request indicates that the image URL was requested; it does not
prove that a person clicked the email in their inbox or read it.

-   Images can be blocked, causing missed open signals.
-   Gmail and other clients may proxy, cache, preload, or otherwise
    process images.
-   Security scanners can request the pixel and create false opens.
-   Apple Mail Privacy Protection and similar features can make open
    timing inaccurate.
-   Repeated image requests can occur.

Store the first detected time and optionally raw events. Explain these
limitations in the product. Do not claim 100% human-open detection.

## 3. MVP scope

Required: - Gmail Chrome extension, Manifest V3. - React extension popup
and React web dashboard. - Node.js + Express API. - MongoDB. -
Authentication and user-specific data isolation. - Per-compose tracking
on/off toggle. - Unique token per tracked email. - Automatic pixel
injection into outgoing HTML. - `Sent` and `Open detected` states. -
First detected timestamp. - Secure public pixel endpoint returning a
transparent 1x1 GIF. - Pagination, validation, error handling, rate
limiting, and tests.

Not required in MVP: - Link click tracking. - Per-recipient analytics
for group emails. - Campaigns, bulk sending, teams, or AI writing. -
Recipient Gmail access.

## 4. Architecture

``` text
Sender Gmail compose
       |
       v
MailPulse Chrome extension
       | POST /api/tracking (authenticated)
       v
Express API ----------------------> MongoDB
       | returns unique token
       v
Extension inserts pixel into compose HTML
       |
       v
Gmail sends email to recipient
       |
       v
Recipient opens email (if images load)
       |
       | GET /track/:token.gif
       v
Public pixel endpoint ------------> MongoDB
       |                              |
       v                              v
Returns transparent GIF         Saves open event
                                      |
                                      v
React dashboard <--- authenticated GET /api/tracking
```

## 5. Suggested repository structure

Adapt to the existing repository. Inspect it before creating or moving
files.

``` text
mailpulse/
  extension/
    manifest.json
    src/content/gmail.js
    src/content/composeObserver.js
    src/content/sendHandler.js
    src/content/pixelInjector.js
    src/background/serviceWorker.js
    src/popup/App.jsx
  server/
    src/config/db.js
    src/middleware/auth.js
    src/models/User.js
    src/models/Tracking.js
    src/models/OpenEvent.js
    src/routes/auth.routes.js
    src/routes/tracking.routes.js
    src/routes/pixel.routes.js
    src/controllers/tracking.controller.js
    src/controllers/pixel.controller.js
    src/services/token.service.js
    src/app.js
    src/server.js
  dashboard/
    src/pages/
    src/components/
    src/services/
    src/App.jsx
```

## 6. MongoDB models

### Tracking

One document per tracked outgoing email:

``` js
{
  userId: ObjectId,
  trackingTokenHash: String,
  recipient: String,
  subject: String,
  status: "sent" | "opened",
  sentAt: Date,
  firstOpenedAt: Date | null,
  createdAt: Date,
  updatedAt: Date
}
```

Add: - Unique index on `trackingTokenHash`. - Index on
`{ userId: 1, sentAt: -1 }`. - Ownership checks on every private
read/update. - Data minimization and a defined retention period.

Store only a hash of the token, not the raw token.

### OpenEvent (recommended)

``` js
{
  trackingId: ObjectId,
  occurredAt: Date,
  requestKind: "pixel"
}
```

Keep raw pixel events separate from the summary status. Avoid collecting
IP addresses or detailed fingerprinting unless a reviewed product need
exists.

## 7. Token generation

Generate tokens on the backend using Node's crypto module:

``` js
import crypto from "node:crypto";

export function createTrackingToken() {
  return crypto.randomBytes(32).toString("base64url");
}

export function hashTrackingToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}
```

Flow: 1. Backend creates random token. 2. Backend stores only its
SHA-256 hash. 3. Backend returns the raw token once to the authenticated
extension. 4. Extension inserts it into the pixel URL. 5. Pixel endpoint
hashes the incoming token to find the record.

Never log raw tokens.

## 8. API endpoints

All private endpoints require authentication. The pixel endpoint is
public because the recipient is not signed in.

### Create record

`POST /api/tracking`

Authenticated body:

``` json
{
  "recipient": "recipient@example.com",
  "subject": "Project details"
}
```

Backend must derive `userId` from the authenticated user, never trust a
client-supplied `userId`. Create a record with `status: "sent"` and
`sentAt`, generate the token, store its hash, and return:

``` json
{
  "trackingId": "DATABASE_RECORD_ID",
  "trackingToken": "OPAQUE_RANDOM_TOKEN",
  "status": "sent"
}
```

### List records

`GET /api/tracking`

-   Require authentication.
-   Query only records owned by `req.user.id`.
-   Add pagination.
-   Never return token or token hash.

### Get one record

`GET /api/tracking/:id`

-   Require authentication.
-   Query by both `_id` and `userId`.
-   Return 404 if not owned by current user.

### Pixel endpoint

`GET /track/:token.gif`

-   Public endpoint; no recipient login or extension required.
-   Validate token format and length.
-   Hash token and find matching record.
-   Record an open event.
-   Set `firstOpenedAt` only once.
-   Set status to `opened`.
-   Return a transparent GIF even for an unknown token; do not reveal
    token validity.
-   Do not expose email data in the response.
-   Send no-cache headers.

Example handler (adapt imports and model names to the repository):

``` js
import crypto from "node:crypto";
import express from "express";
import Tracking from "../models/Tracking.js";
import OpenEvent from "../models/OpenEvent.js";

const router = express.Router();
const PIXEL = Buffer.from(
  "R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=",
  "base64"
);

router.get("/:token.gif", async (req, res) => {
  res.set({
    "Content-Type": "image/gif",
    "Content-Length": String(PIXEL.length),
    "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
    "Pragma": "no-cache",
    "Expires": "0",
    "X-Content-Type-Options": "nosniff"
  });

  try {
    const token = req.params.token;

    if (!/^[A-Za-z0-9_-]{30,100}$/.test(token)) {
      return res.status(200).end(PIXEL);
    }

    const tokenHash = crypto
      .createHash("sha256")
      .update(token)
      .digest("hex");

    const tracking = await Tracking.findOne({
      trackingTokenHash: tokenHash
    });

    if (tracking) {
      const now = new Date();

      await OpenEvent.create({
        trackingId: tracking._id,
        occurredAt: now,
        requestKind: "pixel"
      });

      // Atomic first-open update: never overwrite the first timestamp.
      await Tracking.updateOne(
        { _id: tracking._id, firstOpenedAt: null },
        {
          $set: { status: "opened", firstOpenedAt: now }
        }
      );
    }

    return res.status(200).end(PIXEL);
  } catch (error) {
    // Never log the raw token.
    console.error("Pixel endpoint error:", error.message);
    return res.status(200).end(PIXEL);
  }
});

export default router;
```

Mount consistently:

``` js
app.use("/track", pixelRoutes);
```

With the router path `/:token.gif`, the final URL is
`/track/:token.gif`. Avoid accidentally defining `/track` again inside
the router, which would create a duplicated path.

## 9. Gmail extension implementation

This is the most fragile part. Gmail is a dynamic web application and
its DOM can change. Inspect the current repository and current Gmail
DOM; do not assume one permanent selector.

### Compose detection

-   Detect compose windows as they appear.
-   Scope all selectors to the relevant compose container.
-   Support multiple simultaneous compose windows.
-   Identify recipient, subject, body, and tracking toggle for that
    exact compose window.
-   Do not mix tokens between compose windows.
-   Do nothing to the message when tracking is off.
-   Preserve original body, formatting, links, signature, and
    attachments.
-   Avoid injecting duplicate pixels.

Gmail compose bodies commonly use `contenteditable`, but inspect actual
current DOM before choosing selectors.

### Pixel creation

``` js
function buildTrackingPixel(apiBaseUrl, token) {
  const img = document.createElement("img");
  img.src = `${apiBaseUrl}/track/${encodeURIComponent(token)}.gif`;
  img.width = 1;
  img.height = 1;
  img.alt = "";
  img.setAttribute("aria-hidden", "true");
  img.style.cssText =
    "display:block;width:1px;height:1px;border:0;opacity:0;";
  return img;
}
```

Insert at the end of the correct compose editor without replacing its
existing HTML. Use DOM APIs; do not build HTML with untrusted string
concatenation. Verify that Gmail retains the image in the actual sent
message. The URL must be HTTPS in production, not a data URL.

### Send handling --- critical

Do not assume that listening only for a Gmail Send button click is
enough. Test: - Send button click. - Keyboard shortcut send (such as
Ctrl+Enter when enabled). - Multiple compose windows. - Gmail rerenders
and delayed DOM updates. - Double-click send. - Network/API failure. -
Gmail send failure and undo-send behavior.

The backend record must be created and pixel inserted **before Gmail
serializes and sends the message**. Do not call the API after Gmail has
already sent; that would produce an untracked email.

Suggested flow: 1. Detect send intent for a specific compose window. 2.
Check tracking is enabled. 3. Prevent duplicate processing for that
compose instance. 4. Read recipient and subject from that compose
window. 5. Call `POST /api/tracking` with the user's auth token. 6.
Receive unique token. 7. Insert pixel into that compose window. 8. Allow
Gmail to proceed with sending. 9. If possible, confirm successful send
before treating it as sent. 10. If send fails, do not display a false
successful state; mark send failure or clean up through a secure
endpoint.

If the extension cannot reliably pause and resume Gmail's send action,
do not ship a brittle workaround. Build a proof of concept and inspect
the received message's HTML. Do not claim keyboard sending is supported
until it has been tested.

### Extension auth

-   Associate extension with the signed-in MailPulse user.
-   Store auth data using appropriate Chrome extension storage.
-   Never include server secrets in extension code.
-   Use HTTPS.
-   Restrict host permissions to required Gmail and API origins.
-   Do not request broad Gmail mailbox OAuth scopes for pixel injection
    unless a concrete feature requires them.

## 10. Dashboard

One row per tracked outgoing email:

  Recipient           Subject           Status          First open detected
  ------------------- ----------------- --------------- ---------------------
  rahul@example.com   Project details   Sent            ---
  amit@example.com    Meeting notes     Open detected   10:42 AM
  priya@example.com   Proposal          Sent            ---

Rules: - On successful send, show `Sent`. - Only a matching pixel
request may change that record to `Open detected`. - Token A must never
update email B. - Never overwrite `firstOpenedAt`. - Repeated requests
must not create duplicate dashboard rows. - Scope all data to the
authenticated user. - Start with polling every 15--30 seconds while
dashboard is active; add WebSockets later if needed. - Explain
approximate accuracy in the UI.

## 11. Security and privacy

Before public deployment: - HTTPS for dashboard, API, and pixel. -
Authentication on private endpoints. - User ownership checks on all
reads/updates. - Strong random tokens; store hashes. - Rate-limit
authentication and public pixel endpoint. - Validate inputs. - CORS
allowlist; no wildcard origins with credentials. - Keep secrets in
server-side environment variables. - Avoid logging email bodies or raw
tokens. - Minimize personal data and define retention/deletion. -
Publish a privacy policy and disclose tracking. - Provide a tracking-off
switch. - Review applicable privacy, electronic communications, and
anti-spam laws.

## 12. Testing checklist

### Backend

-   New record returns a unique token.
-   Raw token is not stored.
-   Correct token updates only its matching record.
-   Unknown token returns a valid transparent GIF.
-   First-open time is set once.
-   User A cannot access User B's records.
-   Private endpoints reject unauthenticated requests.
-   Pixel endpoint does not expose recipient or subject.
-   Repeated pixel requests do not create duplicate dashboard rows.

### Extension

-   Tracking off leaves email unchanged.
-   Tracking on adds pixel to the actual sent HTML.
-   Existing body and formatting remain intact.
-   Multiple compose windows use separate tokens.
-   Multiple recipients are treated as one email-level status in MVP.
-   Mouse Send is tested.
-   Keyboard send is tested or explicitly documented as unsupported.
-   API failure does not silently claim tracking succeeded.
-   Double-click does not create duplicate records.
-   Test HTML and plain-text messages.
-   Test with recipient extension uninstalled.
-   Test image blocking and Gmail image proxy behavior.

### End-to-end

1.  Sign in as sender.
2.  Compose and send a tracked email to a separate test mailbox.
3.  Confirm dashboard initially shows `Sent`.
4.  Open the received email with images enabled.
5.  Confirm backend receives pixel request.
6.  Confirm only that email changes to `Open detected`.
7.  Send a second email and verify its status remains `Sent` until its
    own pixel is requested.
8.  Repeat with no MailPulse extension installed in recipient browser.

## 13. Implementation phases

### Phase 1 --- Backend pixel proof

-   Tracking model.
-   Secure token generation and hashing.
-   `POST /api/tracking`.
-   Public `GET /track/:token.gif`.
-   MongoDB first-open update.
-   Backend tests.

### Phase 2 --- Gmail extension proof of concept

-   Detect one compose window.
-   Add tracking toggle.
-   Create tracking record before send.
-   Inject pixel into compose HTML.
-   Send to a test mailbox and inspect the received email.
-   Verify correct token updates correct record.

### Phase 3 --- Authentication and dashboard

-   Sign-in.
-   User ownership.
-   Authenticated list/detail endpoints.
-   React dashboard and status.
-   Polling.

### Phase 4 --- Hardening

-   Multiple compose windows.
-   Keyboard send support only if reliably implemented.
-   Error recovery and duplicate prevention.
-   Privacy/security review.
-   Automated tests and deployment.

## 14. Environment variables

Example placeholders only:

``` env
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/mailpulse
CLIENT_URL=http://localhost:5173
API_BASE_URL=http://localhost:5000
JWT_SECRET=replace_with_a_long_random_secret
GOOGLE_CLIENT_ID=replace_with_google_oauth_client_id
```

Never commit `.env`. Commit `.env.example` with placeholders only.

## 15. Instructions for Cursor

Before changing code:

1.  Audit the entire existing repository. Identify extension, backend,
    dashboard, models, routes, auth, and current Gmail send
    interception.
2.  Read the current `manifest.json`, content scripts, send handler,
    tracking model, and API routes.
3.  Reuse existing working code. Do not create duplicate
    apps/models/routes.
4.  Identify route mismatches. For example, if server uses
    `app.use("/track", pixelRoutes)`, router route `/:token.gif`
    produces `/track/:token.gif`.
5.  Secure private endpoints before deployment. A public
    `GET /api/tracking` is not acceptable.
6.  Present a concise file-by-file plan before large changes.
7.  Implement in phases. Run tests after each phase and report passed,
    failed, and unverified items.
8.  Do not claim Gmail interception works until an end-to-end test
    confirms the pixel is present in the received email.
9.  Do not use fake success states.
10. Never describe a pixel request as proof a person read the email. Use
    `Open detected`.
11. Keep secrets server-side and provide `.env.example`.
12. Provide exact local setup, run, test, and deployment instructions.

### Cursor's first task

Start with a repository audit and a short implementation plan. Then
implement **Phase 1 only**: tracking model, secure token storage,
create-record API, public pixel endpoint, MongoDB update, and tests. Do
not rewrite the Gmail extension until Phase 1 passes. Then implement the
Gmail compose/send proof of concept and verify it with a real test
mailbox.

------------------------------------------------------------------------

## Final product rule

**Sending creates a `Sent` record. A matching tracking-pixel request may
change that exact record to `Open detected`. The recipient does not need
MailPulse installed. The sender's extension automatically inserts the
pixel into the outgoing email HTML before sending. This is an
approximate open signal, not proof of a human reading or clicking the
email.**
