import type { Database } from "@/lib/db/database";

/** Monday (Australia/Sydney) of the week containing `now`, as YYYY-MM-DD. */
export function weekStart(now = new Date()): string {
  const local = new Date(now.toLocaleString("en-US", { timeZone: "Australia/Sydney" }));
  const day = (local.getDay() + 6) % 7; // Monday = 0
  local.setDate(local.getDate() - day);
  const y = local.getFullYear();
  const m = String(local.getMonth() + 1).padStart(2, "0");
  const d = String(local.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export interface Allowance {
  allowed: boolean;
  used: number;
  limit: number | null;
  overage: boolean;
}

/** Placeholder until billing (Phase 8): every company may create requests. */
export async function checkQuoteAllowance(_database: Database, _companyId: string): Promise<Allowance> {
  return { allowed: true, used: 0, limit: null, overage: false };
}

export async function recordQuoteUsage(database: Database, companyId: string, now = new Date()) {
  await database.asSystem((tx) =>
    tx.query(
      `insert into public.usage (company_id, week_start, quotes_count) values ($1, $2, 1)
       on conflict (company_id, week_start) do update set quotes_count = public.usage.quotes_count + 1`,
      [companyId, weekStart(now)],
    ),
  );
}
