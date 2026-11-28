import type { Database } from "@/lib/db/database";

export type PlanId = "trial" | "basic" | "pro" | "enterprise" | "none";

export interface PlanFeatures {
  weeklyQuotes: number;
  customLogo: boolean;
  photoRetentionDays: number;
}

/** Feature flags per plan (Phase 8 adds billing; the trial gets Pro features). */
export const PLAN_FEATURES: Record<PlanId, PlanFeatures> = {
  trial: { weeklyQuotes: 60, customLogo: true, photoRetentionDays: 30 },
  basic: { weeklyQuotes: 20, customLogo: false, photoRetentionDays: 30 },
  pro: { weeklyQuotes: 60, customLogo: true, photoRetentionDays: 365 },
  enterprise: { weeklyQuotes: 150, customLogo: true, photoRetentionDays: 3 * 365 },
  none: { weeklyQuotes: 0, customLogo: false, photoRetentionDays: 30 },
};

export async function planFeatures(database: Database, companyId: string): Promise<PlanFeatures> {
  const [c] = await database.asSystem((tx) =>
    tx.query<{ plan: PlanId }>("select plan from public.companies where id = $1", [companyId]),
  );
  return PLAN_FEATURES[c?.plan ?? "none"];
}
