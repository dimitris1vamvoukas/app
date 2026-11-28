# Setup

Everything runs locally **without any keys**: each external service falls back to a realistic mock (local
PGlite database, local auth and file storage, mock AI, mock SMS/email outbox, mock maps, test checkout). Add keys
one service at a time; each one switches that service to the real provider.

Never commit keys. Put them in `.env.local` (git-ignored) locally and in Vercel → Project → Settings →
Environment Variables in production. The full list is in [`.env.example`](.env.example).

## 1. Local development

Requirements: Node 22+.

```bash
npm ci
```

```bash
npm run db:seed        # optional: two demo companies (see output for the login)
```

```bash
npm run dev            # http://localhost:3000
```

```bash
npm run check          # typecheck, lint, format, unit tests, build, e2e
```

Mock SMS and emails are written to `.data/storage/outbox.jsonl` (and served at `/api/dev/outbox` in dev).

## 2. Production checklist (Vercel)

1. **APP_URL** = your production URL (e.g. `https://app.movequote.com.au`).
2. **APP_SECRET** = 48+ random characters (`openssl rand -base64 48`). Signs sessions and file links.
3. **CRON_SECRET** = random string. Vercel Cron calls `/api/cron/purge` daily (see `vercel.json`).
4. Supabase (database, auth, storage) — required on Vercel.
5. Inngest — recommended on Vercel (background analysis survives function timeouts).
6. At least one vision provider key (Claude and/or Gemini).
7. Twilio, Resend, Google Maps, Stripe, Sentry as below.

Deploy: import the GitHub repository in Vercel (framework: Next.js, region `syd1` is set in `vercel.json`), add the
environment variables, deploy. Then run the database migrations (step 3.3).

## 3. Accounts and keys

### 3.1 Supabase (Postgres, Auth, Storage)

1. Create a project at supabase.com, region **Sydney (ap-southeast-2)**.
2. Project Settings → API: copy **Project URL** → `NEXT_PUBLIC_SUPABASE_URL`, **anon key** →
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`, **service_role key** → `SUPABASE_SERVICE_ROLE_KEY` (server only, never expose).
3. Project Settings → Database → Connection string (URI, **transaction pooler**, port 6543) → `DATABASE_URL`.
   Apply migrations from your machine: `DATABASE_URL=... npm run db:migrate`.
4. Storage → New bucket `quote-media`, **Private** (not public). Set `SUPABASE_STORAGE_BUCKET=quote-media`.
5. Authentication → Providers → Email: enabled. For an instant start, turn off "Confirm email" (or keep it on
   and configure SMTP; users then confirm before signing in). Set Site URL to `APP_URL`.

Supabase mode is used only when `DATABASE_URL` and the three Supabase keys are all set.

### 3.2 Inngest (background jobs)

1. Create an app at inngest.com → Event key → `INNGEST_EVENT_KEY`; Signing key → `INNGEST_SIGNING_KEY`.
2. Install the Inngest Vercel integration (or add the app URL `https://<APP_URL>/api/inngest`).
   Functions: room detection, quote analysis, daily retention purge (03:00 Sydney).

### 3.3 Vision AI (most important)

- **Claude**: console.anthropic.com → API keys → `ANTHROPIC_API_KEY`. Default model `claude-opus-5-5`
  (`ANTHROPIC_MODEL`), effort `high` (`ANTHROPIC_EFFORT`).
- **Gemini**: aistudio.google.com → API key → `GEMINI_API_KEY`, model `GEMINI_MODEL` (default `gemini-2.5-pro`).
- `VISION_PROVIDER=claude|gemini` picks the production provider (default: Claude if keyed, else Gemini).
- Compare providers on your own photos before choosing:

  ```bash
  npm run eval:detection -- eval/<your-case> --providers claude,gemini
  ```

  See [`eval/README.md`](eval/README.md) for the case format. Use real customer photos only with permission.

### 3.4 Voice-note transcription

- **Deepgram** (preferred, `nova-3`, en-AU): console.deepgram.com → API key → `DEEPGRAM_API_KEY`; or
- **OpenAI Whisper**: platform.openai.com → API key → `OPENAI_API_KEY`.

### 3.5 Google Maps (address autocomplete + drive time with traffic)

1. console.cloud.google.com → new project → enable **Places API (New)** and **Routes API** → set up billing.
2. Credentials → Create API key → restrict it to those two APIs (server key: IP restriction isn't practical on
   Vercel, so rely on API restrictions + quotas). → `GOOGLE_MAPS_API_KEY`. The key is only used server-side.

### 3.6 Twilio (SMS)

1. twilio.com → buy an Australian mobile number (or register an alphanumeric sender ID).
2. `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` (E.164, e.g. `+61400000000`, or the sender ID).

### 3.7 Resend (email)

1. resend.com → add and verify your sending domain (DNS records).
2. API key → `RESEND_API_KEY`; `EMAIL_FROM="MoveQuote <quotes@yourdomain.com.au>"`.

### 3.8 Stripe (billing)

1. dashboard.stripe.com (start in **test mode**). Settings → Business: Australia, AUD.
2. Tax: Product catalogue → Tax rates → create **GST 10%, exclusive**, jurisdiction AU → id → `STRIPE_TAX_RATE_GST`.
3. Products (recurring, **weekly**, AUD, prices exclusive of tax):
   - Basic $79 → price id `STRIPE_PRICE_BASIC`
   - Pro $149 → `STRIPE_PRICE_PRO`
   - Enterprise $299 → `STRIPE_PRICE_ENTERPRISE`
   - Billing → Meters → create meter, event name **`quote_overage`**, sum of `value`, customer mapping
     `stripe_customer_id`. Then a weekly **metered** price of $2 on that meter → `STRIPE_PRICE_ENTERPRISE_OVERAGE`.
4. Settings → Billing → Customer portal: enable updating payment methods, invoices, cancellation, switching
   between the three prices.
5. Developers → API keys → secret key → `STRIPE_SECRET_KEY`.
6. Developers → Webhooks → add endpoint `https://<APP_URL>/api/stripe/webhook` with events
   `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`,
   `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed` → signing secret →
   `STRIPE_WEBHOOK_SECRET`.
7. Test locally: `stripe listen --forward-to localhost:3000/api/stripe/webhook`.

Without `STRIPE_SECRET_KEY` a test checkout page activates plans locally. It is disabled in production unless
`ALLOW_MOCK_BILLING=1` (never set that on a real deployment).

### 3.9 Sentry (errors)

sentry.io → new Next.js project → DSN → `SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_DSN`. Personal data collection is
disabled and customer link tokens are redacted from URLs. (Source-map upload is not configured; add
`withSentryConfig` + `SENTRY_AUTH_TOKEN` if you want readable stack traces.)

## 4. Operations notes

- **Retention**: photos/voice recordings are deleted daily per plan (Basic and trial 30 days, Pro 1 year,
  Enterprise 3 years). Quotes and inventories are kept.
- **Rate limiting** is in-memory per server instance (proxy + handlers). For strict global limits across many
  instances, back `src/lib/rate-limit.ts` with Redis (e.g. Upstash).
- **Upload size**: Vercel limits request bodies to 4.5 MB; photos are compressed in the browser to well below
  that. The server accepts up to 10 MB elsewhere.
- **Verification after each release**: `npm run verify:remote` checks that GitHub matches your local commit and
  that a fresh clone passes all checks. GitHub Actions runs `npm run check` on every push.
