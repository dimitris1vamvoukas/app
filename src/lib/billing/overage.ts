import "server-only";
import type { Database } from "@/lib/db/database";
import { billing } from "./provider";
import { weekStart } from "./usage";

/** Reports one Enterprise extra quote to Stripe (best effort; the count in public.usage is the source of truth). */
export async function reportOverage(database: Database, companyId: string) {
  const [c] = await database.asSystem((tx) =>
    tx.query<{ stripe_customer_id: string | null }>(
      "select stripe_customer_id from public.companies where id = $1",
      [companyId],
    ),
  );
  if (!c?.stripe_customer_id) return;
  try {
    await billing().reportOverage(c.stripe_customer_id, 1);
    await database.asSystem((tx) =>
      tx.query(
        "update public.usage set overage_reported = overage_reported + 1 where company_id = $1 and week_start = $2",
        [companyId, weekStart()],
      ),
    );
  } catch (err) {
    console.error("overage report failed", err instanceof Error ? err.message : err);
  }
}
