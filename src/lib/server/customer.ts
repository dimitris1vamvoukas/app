import "server-only";
import { db } from "@/lib/db";
import { isRateLimited, rateLimit } from "@/lib/rate-limit";
import { storage } from "@/lib/storage";
import { planFeatures } from "@/lib/billing/plans";
import { clientIp } from "./request";
import { resolveCustomerToken, type TokenResolution } from "./requests";

export interface Branding {
  companyName: string;
  logoUrl: string | null;
}

export type CustomerContext =
  | {
      status: "ok";
      quoteId: string;
      companyId: string;
      quoteStatus: string;
      branding: Branding;
      token: string;
    }
  | { status: "expired"; branding: Branding }
  | { status: "invalid" }
  | { status: "rate_limited" };

async function branding(companyId: string): Promise<Branding> {
  const database = await db();
  const features = await planFeatures(database, companyId);
  const [c] = await database.asSystem((tx) =>
    tx.query<{ name: string; logo_path: string | null }>(
      "select name, logo_path from public.companies where id = $1",
      [companyId],
    ),
  );
  return {
    companyName: c?.name ?? "",
    logoUrl: c?.logo_path && features.customLogo ? await storage().signedUrl(c.logo_path, 3600) : null,
  };
}

/** Resolves a customer token for pages and route handlers. Failed lookups are rate-limited per IP. */
export async function customerContext(token: string): Promise<CustomerContext> {
  const ip = await clientIp();
  // Legit customers make many requests (uploads); guessers make many *invalid* ones.
  if (!rateLimit(`token-req:${ip}`, 600, 60_000).ok || isRateLimited(`token-bad:${ip}`, 10)) {
    return { status: "rate_limited" };
  }
  const database = await db();
  const r: TokenResolution = await resolveCustomerToken(database, token);
  if (r.status === "invalid") {
    rateLimit(`token-bad:${ip}`, 10, 10 * 60_000);
    return { status: "invalid" };
  }
  if (r.status === "expired") return { status: "expired", branding: await branding(r.companyId) };
  return {
    status: "ok",
    quoteId: r.quoteId,
    companyId: r.companyId,
    quoteStatus: r.quoteStatus,
    branding: await branding(r.companyId),
    token,
  };
}
