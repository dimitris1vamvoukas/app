import { z } from "zod";

/**
 * Server-side environment. Every external service key is optional: when it is missing the app falls back to
 * the mock implementation of that service, so the whole product can run and be tested without any keys.
 */
const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  APP_SECRET: z.string().min(32).optional(),
  DATABASE_URL: z.string().optional(),
  PGLITE_DIR: z.string().optional(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url().optional(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_STORAGE_BUCKET: z.string().default("quote-media"),
  LOCAL_STORAGE_DIR: z.string().optional(),
  INNGEST_EVENT_KEY: z.string().optional(),
  INNGEST_SIGNING_KEY: z.string().optional(),
  VISION_PROVIDER: z.enum(["claude", "gemini", "mock"]).optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_MODEL: z.string().default("claude-opus-5-5"),
  ANTHROPIC_EFFORT: z.enum(["low", "medium", "high", "xhigh", "max"]).default("high"),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().default("gemini-2.5-pro"),
  OPENAI_API_KEY: z.string().optional(),
  DEEPGRAM_API_KEY: z.string().optional(),
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY: z.string().optional(),
  TWILIO_ACCOUNT_SID: z.string().optional(),
  TWILIO_AUTH_TOKEN: z.string().optional(),
  TWILIO_FROM_NUMBER: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("MoveQuote <quotes@example.com>"),
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_PRICE_BASIC: z.string().optional(),
  STRIPE_PRICE_PRO: z.string().optional(),
  STRIPE_PRICE_ENTERPRISE: z.string().optional(),
  STRIPE_PRICE_ENTERPRISE_OVERAGE: z.string().optional(),
  STRIPE_TAX_RATE_GST: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),
  CRON_SECRET: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    const parsed = schema.safeParse(
      Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v !== "")),
    );
    if (!parsed.success) {
      throw new Error(`Invalid environment: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
    }
    cached = parsed.data;
    if (
      cached.NODE_ENV === "production" &&
      !cached.APP_SECRET &&
      process.env.NEXT_PHASE !== "phase-production-build"
    ) {
      if (process.env.ALLOW_DEV_SECRET !== "1") {
        throw new Error("APP_SECRET (>= 32 chars) is required in production");
      }
    }
  }
  return cached;
}

/** Test helper: forget cached env after mutating process.env. */
export function resetEnvCache() {
  cached = undefined;
}

const DEV_SECRET = "dev-only-secret-do-not-use-in-production-0123456789";

export function appSecret(): string {
  return env().APP_SECRET ?? DEV_SECRET;
}

export function isSupabaseConfigured(): boolean {
  const e = env();
  return Boolean(
    e.NEXT_PUBLIC_SUPABASE_URL && e.NEXT_PUBLIC_SUPABASE_ANON_KEY && e.SUPABASE_SERVICE_ROLE_KEY,
  );
}
