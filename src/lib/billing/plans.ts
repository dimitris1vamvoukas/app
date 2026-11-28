import type { Database } from "@/lib/db/database";

export type PlanId = "trial" | "basic" | "pro" | "enterprise" | "none";
export type PaidPlan = "basic" | "pro" | "enterprise";

export interface PlanFeatures {
  /** Quote requests per week included in the plan. */
  weeklyQuotes: number;
  /** Enterprise: extra quotes beyond the included ones are allowed and billed per unit. */
  overageCents: number | null;
  customLogo: boolean;
  photoRetentionDays: number;
}

/** Weekly prices in AUD cents, excluding GST (10% GST is added by Stripe's tax rate). */
export const PLAN_PRICES_CENTS: Record<PaidPlan, number> = { basic: 7900, pro: 14900, enterprise: 29900 };
export const GST_RATE = 0.1;
export const TRIAL_DAYS = 14;

export const PLAN_FEATURES: Record<PlanId, PlanFeatures> = {
  // The free trial gets Pro features so companies can try branding.
  trial: { weeklyQuotes: 60, overageCents: null, customLogo: true, photoRetentionDays: 30 },
  basic: { weeklyQuotes: 20, overageCents: null, customLogo: false, photoRetentionDays: 30 },
  pro: { weeklyQuotes: 60, overageCents: null, customLogo: true, photoRetentionDays: 365 },
  enterprise: { weeklyQuotes: 150, overageCents: 200, customLogo: true, photoRetentionDays: 3 * 365 },
  none: { weeklyQuotes: 0, overageCents: null, customLogo: false, photoRetentionDays: 30 },
};

export interface CompanyPlan {
  plan: PlanId;
  subscriptionStatus: string;
  trialEndsAt: Date;
}

/** The plan whose features apply right now (an expired trial or a cancelled subscription → "none"). */
export function effectivePlan(c: CompanyPlan, now = new Date()): PlanId {
  if (c.plan === "trial") return now.getTime() < new Date(c.trialEndsAt).getTime() ? "trial" : "none";
  if (c.plan === "none") return "none";
  // past_due keeps working during Stripe's retry window; unpaid/canceled/incomplete_expired stop.
  return ["active", "trialing", "past_due"].includes(c.subscriptionStatus) ? c.plan : "none";
}

export async function loadCompanyPlan(database: Database, companyId: string): Promise<CompanyPlan> {
  const [c] = await database.asSystem((tx) =>
    tx.query<{ plan: PlanId; subscription_status: string; trial_ends_at: Date }>(
      "select plan, subscription_status, trial_ends_at from public.companies where id = $1",
      [companyId],
    ),
  );
  if (!c) return { plan: "none", subscriptionStatus: "none", trialEndsAt: new Date(0) };
  return { plan: c.plan, subscriptionStatus: c.subscription_status, trialEndsAt: c.trial_ends_at };
}

export async function planFeatures(
  database: Database,
  companyId: string,
  now = new Date(),
): Promise<PlanFeatures> {
  return PLAN_FEATURES[effectivePlan(await loadCompanyPlan(database, companyId), now)];
}

export function trialDaysLeft(trialEndsAt: Date, now = new Date()): number {
  return Math.max(0, Math.ceil((new Date(trialEndsAt).getTime() - now.getTime()) / 86400_000));
}
