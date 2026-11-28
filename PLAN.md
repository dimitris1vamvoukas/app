# MoveQuote — MVP plan

SaaS for Australian removalist companies: customer uploads photos per room → AI detects items →
volume (m³ range), time and suggested price → company reviews, edits, approves and sends a branded quote.

**Priority:** object detection + quoting accuracy. Everything else is secondary.

## Working rules

- One phase at a time; a phase is done only when its "Done when" passes.
- End of every phase: `npm run check` (typecheck, lint, Vitest, Playwright when UI exists, build), `npm audit`,
  self-review of the diff, commit, push to GitHub (`dimitris1vamvoukas/app`, branch `main`).
- **End of phase: `npm run ship -- "message"`** = audit + full check → commit → push → `verify:remote`; it stops at
  the first failure so nothing broken is committed or pushed.
- **After every push: `npm run verify:remote`.** It checks that the working tree is clean, that local HEAD and
  GitHub's `main` are the same commit, and that a fresh clone from GitHub runs `npm ci` + `npm audit` +
  `npm run check` successfully. GitHub Actions (`.github/workflows/ci.yml`) runs the same check on every push.
  A phase is only reported as done when both pass.
- Every external service sits behind an interface with a real and a mock implementation. Missing env key → mock.
- Secrets only in env vars (listed in `.env.example` / `SETUP.md`), never in git.

## Architecture decisions

- **DB access:** one SQL data layer. Production: `postgres` driver to Supabase Postgres (`DATABASE_URL`).
  Local/tests without `DATABASE_URL`: **PGlite** (Docker is not available in this environment, so Supabase local
  can't run). Same versioned SQL migrations run on both. A small `auth` schema shim gives PGlite `auth.uid()`
  so the real RLS policies are exercised in tests.
- **Tenant isolation:** every request runs in a transaction with `set local role authenticated` and
  `request.jwt.claims` set to the user → RLS enforces `company_id`. Server code also checks membership explicitly.
- **Auth:** Supabase Auth when keys exist; otherwise local auth (scrypt hashes + signed session cookie).
- **Storage:** Supabase Storage (private bucket, signed URLs) or local disk with HMAC-signed expiring URLs.
- **Jobs:** Inngest when `INNGEST_EVENT_KEY` is set; otherwise the same pipeline runs in-process.

## Phases

- [x] **Phase 0 — base**: project, ESLint, Prettier, Vitest, Playwright, `npm run check`; schema (companies,
      members, quotes, rooms, photos, items, audio_notes, settings, volume_table, usage), RLS, seed.
      _Done when:_ `npm run check` passes and a test proves a company can't read another's data.
- [x] **Phase 1 — companies**: sign-up/login, settings (name, logo, hourly rate 2 men + truck, fixed fee, extra man
      per hour, SMS text), default volume table (~50 items, m³) editable per company.
      _Done when:_ e2e registers a company, changes rates and sees them saved.
- [x] **Phase 2 — customer link**: create request (name, phone), unguessable token, expires in 14 days, SMS.
      _Done when:_ tests prove expired/invalid links don't work.
- [x] **Phase 3 — customer flow (mobile first, no account)**.
      _Done when:_ mobile-viewport e2e completes the whole flow with test photos.
- [x] **Phase 4 — AI analysis (most important)**: blur/duplicate filter, per-room multi-photo detection with Zod JSON,
      verification pass, audio-transcript adjustments, volume range from volume table (AI never computes m³),
      retries/invalid JSON/provider errors, `scripts/eval-detection.ts`.
      _Done when:_ unit tests for volume, dedup and invalid JSON; eval script runs in mock mode.
- [x] **Phase 5 — time & price**: Routes API, load/unload hours, truck/men, price formula, pure functions.
      _Done when:_ known-case tests (2h + 0.5h + 1.5h @ $150 + $150 = $750).
- [x] **Phase 6 — company dashboard**: list/filters/search, detail, edits, approve + PDF preview, SMS/email send,
      evidence page + ZIP, new-quote notification.
      _Done when:_ e2e from customer submit to company approve + send.
- [x] **Phase 7 — customer accepts**: PDF view, accept/reject, company notified.
      _Done when:_ e2e covers accept and reject.
- [x] **Phase 8 — billing**: Stripe weekly AUD + GST plans, 14-day trial, limits, portal, verified webhooks.
      _Done when:_ tests for limits and webhooks (test mode).
- [x] **Phase 9 — launch ready**: Sentry, rate limiting, landing + pricing, terms & privacy, photo retention purge,
      SETUP.md, Vercel prep.
      _Done when:_ `npm run check` passes fully and an end-to-end test covers everything.

## Later (out of scope for now)

- Calendar per truck
- Daily links for drivers
- AI assistant
- Annual billing
- Admin panel

## Phase log

### Phase 0 — done

- **Did:** Next.js 16 (App Router) + TS strict (`noUncheckedIndexedAccess`), Tailwind 4, ESLint 9 flat config
  (next core-web-vitals + TS), Prettier, Vitest, Playwright, `npm run check` (typecheck → lint → prettier →
  vitest → build → e2e). SQL migration `0001_init.sql` with all 10 tables, RLS on every table, membership
  helper, customer (token) policies limited to one open quote, column-level grants for customers, triggers that
  force child rows to inherit `company_id` from their quote. Seed with two tenants. Pinned versions, `npm audit` clean.
- **Tested:** 8 RLS unit tests (read/update/delete/insert across tenants, company_id injection, customer scope,
  protected columns, expired link); e2e smoke (health + home).
- **Environment notes:** Docker daemon unavailable → PGlite + `db/local/shim.sql` (roles anon/authenticated/
  service_role, `auth.uid()`, `auth.users`) instead of Supabase local. TypeScript pinned to 6.0.3 because
  typescript-eslint doesn't support TS 7 yet. `@playwright/test` pinned to 1.63.0 to match the preinstalled Chromium.
- **Pending:** none for this phase.

### Phase 1 — done

- **Did:** `AuthProvider` interface (Supabase Auth when keys + DATABASE_URL exist; otherwise local scrypt +
  signed httpOnly JWT cookie). Sign-up creates company + owner + settings + copy of the 63-item default volume
  table (system context). Sign-in with rate limiting by IP and email, constant-time-ish failure path.
  Settings page (name, logo, contact, hourly rate for 2 men + truck, fixed fee, extra mover/hour, SMS template,
  notification email/phone), all validated with Zod (dollars → integer cents). Logo validated by decoding with
  sharp (PNG/JPG/WebP ≤ 2 MB), re-encoded to 512px PNG, stored privately, shown via signed URL.
  `StorageProvider` (Supabase Storage private bucket / local disk with HMAC-signed expiring URLs).
  Editable volume table (add/edit/delete/restore defaults). shadcn-style UI primitives written by hand
  (Button/Input/Card/Badge/Alert) on cva + tailwind-merge.
- **Tested:** unit (money parsing, schemas, password hashing); e2e: sign-up → change rates → saved after
  reload and re-login; invalid rate rejected; volume table edit persists; `/app` requires login.
- **Pending:** "logo only on Pro" enforced in Phase 8. Supabase session-refresh proxy added in Phase 9.

### Phase 2 — done

- **Did:** "New request" form (name, AU mobile normalised to E.164, optional email; Zod). Token = 32 random
  bytes base64url (256-bit); only its SHA-256 is stored; expires in 14 days; per-company references `Q-1001…`
  with retry on races. `SmsProvider` (Twilio REST / mock outbox) and `EmailProvider` (Resend REST / mock outbox).
  SMS template filled with first name/company/link and the link is always appended if the template lost it.
  `/q/[token]` resolves the token (format check → hash lookup → expiry/status), shows company branding, and
  rate-limits invalid guesses per IP. Dev-only `/api/dev/outbox` (dev or e2e server only, never on Vercel).
- **Tested:** unit: token entropy/format, valid → expired at exactly 14 days, only hash stored, 6 kinds of invalid
  token, status-expired link, cross-tenant creation blocked, SMS body, AU phone parsing. e2e: request → SMS in
  outbox → link opens branded page; tampered/garbage links show "invalid"; landline rejected.
- **Pending:** usage limits plug into `checkQuoteAllowance` in Phase 8.

### Phase 3 — done

- **Did:** Mobile-first `/q/[token]` flow: branded welcome ("exact price, no surprises") → addresses with
  server-proxied autocomplete (Google Places API (New) or mock AU addresses) + date → rooms (quick buttons +
  free name) → photos per room (camera or gallery; compressed in the browser to ≤1600px JPEG; sequential upload
  with exponential backoff, waits for `online`, idempotent on a client UUID; example photo + tips) → access at
  both ends → special items → box estimate → editable summary of detected items (qty ±, "staying", add item,
  optimistic UI, polls while analysing) → optional ≤2 min voice note (MediaRecorder) → privacy consent →
  confirmation with no price. Step + data saved on every step; reopening the link resumes. Server: every action
  re-validates the token and runs as the `anon` RLS context; migration 0002 narrows customer column grants
  (no AI fields, items only as `source='customer'`). Uploads: decoded/re-encoded with sharp (EXIF/GPS stripped),
  ≤10 MB, JPEG/PNG/WebP only, 15/room, 150/quote; audio sniffed by magic bytes, ≤6 MB.
  Detection starts in the background when the customer leaves the photo step (needed for the editable summary):
  vision provider interface (Claude via `@anthropic-ai/sdk` with structured output + server-side refusal fallback,
  Gemini via `@google/genai`, deterministic mock) + job runner (Inngest when keyed, in-process otherwise).
- **Tested:** e2e (Pixel 7 viewport): whole flow with fixture photos incl. a blurry one, resume after reload,
  validation (no photos, no consent), AI items appear and can be edited, confirmation persists; non-image upload
  rejected. Unit: progress save/load, room limit, customer item source enforced by RLS, cross-quote writes blocked,
  submission requirements + single submission + read-only after submit. Image quality: Laplacian blur, pHash
  duplicates, metadata stripping.
- **Notes:** Playwright only has Chromium here, so the phone test uses the Pixel 7 profile (no WebKit/iPhone).
  Vercel limits request bodies to 4.5 MB; browser compression keeps photos well below that.
- **Pending:** voice-note transcription and its effect on the list happen in Phase 4.

### Phase 4 — done

- **Did:** Pipeline per room (`runRoomDetection`): quality filter (Laplacian blur + pHash; blurry/duplicate photos
  dropped and recorded as warnings; sharpest of a duplicate set kept) → all usable photos of the room in ONE call
  (≤12, labelled "Photo N") → Zod-validated JSON (key/label/qty/confidence/photo indexes/size class) → code-level
  dedupe (same key co-visible in a photo = distinct, across disjoint photos = same object, take max) →
  verification pass (model re-checks the list against the photos for duplicates, missing items, errors and
  built-ins) → dedupe again. Invalid JSON / schema mismatches are retried with a repair hint (2×); transient
  provider errors (429/5xx/timeouts) retried with backoff; non-retryable errors fail fast; a failed verification
  keeps the first pass with a warning; a failed room is flagged and the quote still reaches review.
  Quote analysis (`analyseQuote`, run by Inngest/inline after submit): detection up to date → voice note
  transcribed (Deepgram nova-3 en-AU / Whisper / mock) → LLM extracts explicit instructions ("the sofa stays",
  "also a bike in the garage") → applied once (idempotent) → volume range from the company's volume table
  (`computeVolume`: variance range, low-confidence widens the upper bound, staying items excluded, boxes =
  max(detected, customer estimate), declared specials added if not seen, handling minutes) → warnings
  (blurry/duplicate/failed/low confidence/customer edits/unknown keys) → `pending_review`.
  Prompts are shared by all providers; customer text is sanitised and framed as data (prompt-injection guard).
  `scripts/eval-detection.ts` + `eval/example-house` (synthetic photos, truth.json): matched / missing /
  invented, precision/recall/F1, m³ error and whether truth is inside the range, cost and time per quote.
- **Tested:** unit: volume (range, staying, low confidence, boxes max-not-sum, specials, unknown keys,
  invariants), dedupe (same object in 2 photos, co-visible pairs, disjoint counts, labels, normalisation), JSON
  (fenced/chatty, schema mismatch, repair-then-success, give-up, bad values), provider errors (retry 5xx, no
  retry 401, persistent outage), verification failure fallback, size-class fallback, voice-note planning, mock
  transcript extraction; integration on PGlite (photo filtering, voice note marks sofa staying, volume incl. boxes
  and piano, status pending_review, re-run idempotent, outage path); eval scoring + example case in mock mode.
- **Pending:** real-photo eval cases need real customer photos + moving-day inventories (see eval/README.md).

### Phase 5 — done

- **Did:** `RoutesProvider` (Google Routes API `computeRoutes`, TRAFFIC_AWARE, departure 08:00 Sydney time on the
  move date (AEST/AEDT aware), field mask duration+distance; mock = haversine × 1.35 at urban/highway speeds; falls
  back to mock with a warning on errors). Pure functions in `src/lib/pricing/estimate.ts`: crew (2/3/4 by volume,
  piano/safe ≥3, grand piano/pool table 4), truck (smallest of 3t–10t fitting max m³ / 0.9 packing efficiency,
  multiple loads beyond 10t), access factor per address (stairs 10%/flight, lift +10% +2%/floor, parking, carry
  distance), load hours = m³ / (men × 2.5 m³/man-hour) × origin factor, unload 1.25× faster × destination factor,
  travel (×3 for two loads), extra handling minutes shared by the crew, total rounded up to 15 min, hours range
  from min/max volume, price = hours × (rate + extra men × extra rate) + fixed fee, in integer cents.
  Estimate computed after the analysis (outside DB transactions) and stored in `quotes.estimate`.
- **Tested:** known case 2 h + 30 min + 1.5 h @ $150 + $150 = $750; extra men; quarter-hour rounding; a full
  10 m³ estimate; access factors (stairs, lift, parking, carry cap, origin vs destination); crew/truck boundaries;
  two loads; mock route Parramatta→Bondi; AEST/AEDT departure; integration: stored estimate matches the formula.
- **Pending:** constants (2.5 m³/man-hour, factors, truck sizes) are sensible defaults; expose them per company
  later if customers ask.

### Phase 6 — done

- **Did:** Quote list (status tabs incl. pending review / approved / sent / accepted / rejected, search over name,
  phone, email, reference and addresses with LIKE wildcards escaped). Quote detail: route (km + time with
  traffic), access both ends, specials, boxes, photos per room (unused blurry/duplicate ones dimmed and labelled),
  inventory per room with source, confidence badge, customer edits, original AI count, verification changes;
  company can change quantities, mark staying, add/remove items and recalculate volume + suggestion without
  re-calling the AI; warnings in plain English; voice-note player, transcript, applied/unmatched adjustments;
  system suggestion (volume range, crew, truck, load/travel/unload/extra hours, price + range); editable final
  hours/men/truck/price/notes with "use hours × rate". PDF (react-pdf, company logo if the plan allows, inventory,
  crew/truck/time, hourly rate incl. extra men, fixed fee, total inc. GST, note that time is an estimate and the
  charge follows actual hours in 15-min increments). Approve stores the PDF privately; Send rotates the customer
  token (photo link stops working, new 30-day link), sends SMS + email with the PDF. Evidence page (photos with
  Sydney upload time) + ZIP (photos by room, manifest.csv with CSV-injection guard, transcript). New-quote
  notification to the company by email/SMS when analysis finishes.
- **Tested:** unit: list scoping + search + wildcard escaping, PDF render, cross-company approve/save blocked,
  send-before-approve blocked, approve → PDF stored, send → SMS + email with attachment, old token invalid and new
  token valid 30 days, company notification. e2e: customer submits on phone → company notified → list/filter/
  search → detail (route, warnings, confidence) → edit + recalculate → final price + PDF preview → approve →
  send (SMS + email with PDF) → evidence page + ZIP → sent filter; second company gets not-found / 404 for page,
  PDF and ZIP.

### Phase 7 — done

- **Did:** When a quote is sent, the customer's new link opens a quote page (company branding, total inc. GST,
  movers/truck/estimated time, the actual-hours note with the hourly rate incl. extra men and the fixed fee,
  company notes, embedded PDF + view/download). Accept, or Decline with an optional comment. Only `sent` quotes can
  change; repeat clicks return the existing answer (no flipping). The company gets an email/SMS and sees the
  status, time and comment on the quote. PDF served only to a valid link holder. Global framing restricted to
  same-origin (needed for the embedded PDF).
- **Tested:** unit: visibility only when sent, rate incl. extra men, accept → notify + timestamp + no flip,
  decline with comment, can't respond before sending. e2e: accept (old photo link invalid after send, PDF
  served, accept persists after reload, company notified, status + accepted filter) and decline (comment shown to
  the company).

### Phase 8 — done

- **Did:** Plans (weekly, AUD, ex-GST + 10% GST tax rate): Basic $79 (20/week, photos 30 days, no own logo),
  Pro $149 (60/week, own logo, 1 year), Enterprise from $299 (150/week + $2 per extra via a Stripe Billing Meter,
  3 years). 14-day free trial with Pro features; expired trial or cancelled/unpaid subscription → no plan
  (requests blocked), `past_due` keeps a grace period. Weekly limits reset Monday 00:00 Sydney; the slot is
  reserved atomically (row lock) before a request is created, so parallel requests can't exceed the limit.
  Billing page (plan, trial days, usage, plan cards, Stripe Checkout, Customer Portal). `BillingProvider`
  (Stripe SDK / mock test checkout, blocked in production unless explicitly allowed). Webhook endpoint verifies
  `Stripe-Signature` (5-min tolerance), is idempotent via `stripe_events`, handles checkout completed,
  subscription created/updated/deleted (price → plan, period end), invoice paid/failed. Own logo shown to
  customers and on PDFs only on plans that include it.
- **Tested:** unit: allowance at every plan boundary, plan features, trial expiry/past_due/cancelled, Sydney week
  boundaries across DST, Basic 21st request refused with 25 concurrent requests, weekly reset, Enterprise
  overage counted, no-plan isolation; webhooks signed with Stripe's test helper: valid / tampered / unsigned /
  wrong secret / stale, checkout activation, duplicate delivery, price → plan + period end, payment failed,
  cancellation, ignored events/unknown customers. e2e: trial shown → choose Basic → test checkout → plan active
  with 20/week; webhook endpoint accepts signed and rejects unsigned/forged events.

### Phase 9 — done

- **Did:** Sentry (server `instrumentation.ts` + client, only with a DSN; personal-data collection off, customer
  tokens redacted from URLs; `reportError` falls back to the console). Rate limiting: per-IP limits in
  `src/proxy.ts` for API, customer links, login and sign-up, on top of the per-handler limits (login, sign-up,
  token guessing, uploads, autocomplete). Proxy also refreshes Supabase sessions. Landing page with how-it-works
  and pricing; Terms (quotes are estimates approved by the company, charges by actual hours, weekly billing +
  GST, ACL) and Privacy (APPs, overseas recipients/APP 8, retention, access/correction, OAIC). Daily retention
  job (`/api/cron/purge` via Vercel Cron with `CRON_SECRET`, plus an Inngest cron at 03:00 Sydney): deletes photo
  files and voice recordings per plan (30 days / 1 year / 3 years) and expires unanswered links. Vercel prep:
  `vercel.json` (region syd1, cron), hard errors if Vercel runs without Supabase (PGlite / local disk are
  dev-only). SETUP.md with every account and key. Security review → migration 0005 resets Supabase's default
  table grants to least privilege (members can no longer change plan/trial/Stripe columns or usage through
  Supabase's REST API; customers only see company name/logo; server-only tables locked).
- **Tested:** unit: retention per plan (Basic vs Pro, a year later, idempotent), link expiry, rate limiter,
  least-privilege grants. e2e: landing + pricing + legal pages, security headers, cron secret, and a full journey
  through the UI (landing → sign-up → rates → SMS link → customer flow on a phone → AI analysis → notification →
  review → approve/PDF → send → customer accepts → notification → subscribe).
- **Environment notes:** Source-map upload to Sentry not configured (needs `SENTRY_AUTH_TOKEN`). In-memory rate
  limits are per instance; use Redis for strict global limits.

## Status: MVP complete

For a reviewer: [docs/REVIEW.md](docs/REVIEW.md) maps every requirement to code and tests and lists what is not
verified yet.

All phases pass `npm run check`; GitHub Actions runs it on every push and `npm run verify:remote` confirms a
fresh clone of GitHub `main` passes too.

### Before going live (needs the owner)

- Create the accounts and keys in SETUP.md (Supabase, Inngest, Anthropic/Gemini, Deepgram, Google Maps, Twilio,
  Resend, Stripe, Sentry) and run `npm run db:migrate` against Supabase.
- Run `npm run eval:detection` with real customer photos and moving-day inventories to choose the vision
  provider and tune the volume table.
- Have the Terms and Privacy pages reviewed by an Australian lawyer; replace the example contact emails.
