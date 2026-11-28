# MoveQuote

Photo-based moving quotes for Australian removalists. The customer photographs each room from a private SMS link;
AI identifies and counts the items; volume (m³ range), time and a suggested price are calculated from the
company's own volume table and rates; the company reviews, edits, approves and sends a branded PDF quote that the
customer can accept online.

- Stack: Next.js (App Router) + TypeScript, Tailwind, Supabase (Postgres/Auth/Storage, RLS), Inngest, Claude /
  Gemini vision, Deepgram/Whisper, Google Places + Routes, Twilio, Resend, Stripe, react-pdf, Sentry.
- Every external service has a mock, so the whole app runs and is tested without keys.

```bash
npm ci
```

```bash
npm run dev
```

```bash
npm run check
```

- Setup of every account and key: [SETUP.md](SETUP.md)
- Build plan, decisions and progress log: [PLAN.md](PLAN.md)
- Review guide (requirements → code → tests, decisions, known gaps): [docs/REVIEW.md](docs/REVIEW.md)
- Detection evaluation: [eval/README.md](eval/README.md)
