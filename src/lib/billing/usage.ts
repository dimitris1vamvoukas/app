import type { Database } from "@/lib/db/database";
import { effectivePlan, loadCompanyPlan, PLAN_FEATURES, type PlanId } from "./plans";

/** Monday (Australia/Sydney) of the week containing `now`, as YYYY-MM-DD. Weekly limits reset Monday 00:00 Sydney. */
export function weekStart(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const dow = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday"));
  const local = new Date(Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day"))));
  local.setUTCDate(local.getUTCDate() - dow);
  return local.toISOString().slice(0, 10);
}

export interface Allowance {
  allowed: boolean;
  plan: PlanId;
  used: number;
  limit: number;
  /** True when this request would be billed as an extra (Enterprise). */
  overage: boolean;
  reason?: "no_plan" | "limit_reached";
}

/** Pure decision: may the company create one more quote request this week? */
export function decideAllowance(plan: PlanId, used: number): Allowance {
  const f = PLAN_FEATURES[plan];
  if (plan === "none") return { allowed: false, plan, used, limit: 0, overage: false, reason: "no_plan" };
  if (used < f.weeklyQuotes) return { allowed: true, plan, used, limit: f.weeklyQuotes, overage: false };
  if (f.overageCents !== null) return { allowed: true, plan, used, limit: f.weeklyQuotes, overage: true };
  return { allowed: false, plan, used, limit: f.weeklyQuotes, overage: false, reason: "limit_reached" };
}

export async function usedThisWeek(database: Database, companyId: string, now = new Date()): Promise<number> {
  const [u] = await database.asSystem((tx) =>
    tx.query<{ quotes_count: number }>(
      "select quotes_count from public.usage where company_id = $1 and week_start = $2",
      [companyId, weekStart(now)],
    ),
  );
  return u?.quotes_count ?? 0;
}

export async function checkQuoteAllowance(
  database: Database,
  companyId: string,
  now = new Date(),
): Promise<Allowance> {
  const plan = effectivePlan(await loadCompanyPlan(database, companyId), now);
  return decideAllowance(plan, await usedThisWeek(database, companyId, now));
}

/**
 * Atomically counts one quote request. Re-checks the limit inside the row lock so two simultaneous requests
 * can't both take the last slot. Returns the allowance that applied.
 */
export async function recordQuoteUsage(
  database: Database,
  companyId: string,
  now = new Date(),
): Promise<Allowance> {
  const plan = effectivePlan(await loadCompanyPlan(database, companyId), now);
  const week = weekStart(now);
  return database.asSystem(async (tx) => {
    await tx.query(
      "insert into public.usage (company_id, week_start, quotes_count) values ($1, $2, 0) on conflict do nothing",
      [companyId, week],
    );
    const [u] = await tx.query<{ quotes_count: number }>(
      "select quotes_count from public.usage where company_id = $1 and week_start = $2 for update",
      [companyId, week],
    );
    const decision = decideAllowance(plan, u?.quotes_count ?? 0);
    if (!decision.allowed) return decision;
    await tx.query(
      `update public.usage set quotes_count = quotes_count + 1, overage_count = overage_count + $3
        where company_id = $1 and week_start = $2`,
      [companyId, week, decision.overage ? 1 : 0],
    );
    return decision;
  });
}
