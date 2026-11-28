import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

/**
 * Runs before every matched request:
 *  1. coarse per-IP rate limiting for API and customer-link routes (fine-grained limits live in the handlers);
 *  2. refreshes the Supabase auth session cookie when Supabase is configured.
 */
const WINDOW_MS = 60_000;
const LIMITS: { prefix: string; limit: number }[] = [
  { prefix: "/api/q/", limit: 300 },
  { prefix: "/api/stripe/", limit: 600 },
  { prefix: "/api/", limit: 300 },
  { prefix: "/q/", limit: 120 },
  { prefix: "/login", limit: 60 },
  { prefix: "/signup", limit: 30 },
];
const hits = new Map<string, { count: number; resetAt: number }>();

function limited(key: string, limit: number) {
  const scale = Math.max(1, Number(process.env.RATE_LIMIT_SCALE ?? 1) || 1);
  const now = Date.now();
  const b = hits.get(key);
  if (!b || b.resetAt <= now) {
    if (hits.size > 50_000) hits.clear();
    hits.set(key, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  b.count++;
  return b.count > limit * scale;
}

export async function proxy(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const rule = LIMITS.find((l) => path.startsWith(l.prefix));
  if (rule && path !== "/api/health") {
    const ip =
      req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
    if (limited(`${rule.prefix}:${ip}`, rule.limit)) {
      return new NextResponse("Too many requests", { status: 429, headers: { "Retry-After": "60" } });
    }
  }

  const res = NextResponse.next();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (url && anon && process.env.DATABASE_URL && (path.startsWith("/app") || path === "/login")) {
    const supabase = createServerClient(url, anon, {
      cookies: {
        getAll: () => req.cookies.getAll(),
        setAll: (list) => {
          for (const c of list) res.cookies.set(c.name, c.value, c.options);
        },
      },
    });
    await supabase.auth.getUser();
  }
  return res;
}

export const config = {
  matcher: ["/api/:path*", "/q/:path*", "/app/:path*", "/login", "/signup"],
};
