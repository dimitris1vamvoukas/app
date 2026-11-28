import type { Database } from "@/lib/db/database";
import { estimateMove, type Estimate, type SpecialType } from "@/lib/pricing/estimate";
import { mockRoute, type RouteResult, type RoutesProvider } from "@/lib/services/routes";
import type { Access, Place } from "@/lib/validation/customer";
import type { QuoteAnalysis } from "./analyse-quote";

export interface StoredEstimate extends Estimate {
  route: RouteResult & { warning?: string };
  computedAt: string;
}

/** 08:00 in Sydney on the move date (AEST +10 / AEDT +11), used as the traffic-aware departure time. */
export function sydneyMorning(isoDate: string, hour = 8): Date {
  for (const offset of ["+10:00", "+11:00"]) {
    const d = new Date(`${isoDate}T${String(hour).padStart(2, "0")}:00:00${offset}`);
    const h = Number(
      new Intl.DateTimeFormat("en-AU", {
        timeZone: "Australia/Sydney",
        hour: "numeric",
        hourCycle: "h23",
      }).format(d),
    );
    if (h === hour) return d;
  }
  return new Date(`${isoDate}T${String(hour).padStart(2, "0")}:00:00+10:00`);
}

/** Loads what the estimate needs, gets the route (falls back to the mock on provider errors) and prices it. */
export async function buildEstimate(
  deps: { db: Database; routes: RoutesProvider },
  quoteId: string,
  analysis: QuoteAnalysis,
): Promise<StoredEstimate | null> {
  const [q] = await deps.db.asSystem((tx) =>
    tx.query<{
      origin: Place | null;
      destination: Place | null;
      origin_access: Access | null;
      destination_access: Access | null;
      special_items: { type: SpecialType }[] | null;
      move_date: Date | string | null;
      hourly_rate_cents: number;
      fixed_fee_cents: number;
      extra_man_hourly_cents: number;
    }>(
      `select q.origin, q.destination, q.origin_access, q.destination_access, q.special_items, q.move_date,
              s.hourly_rate_cents, s.fixed_fee_cents, s.extra_man_hourly_cents
         from public.quotes q join public.settings s on s.company_id = q.company_id where q.id = $1`,
      [quoteId],
    ),
  );
  if (!q || !q.origin || !q.destination) return null;

  const moveDate =
    q.move_date instanceof Date ? q.move_date.toISOString().slice(0, 10) : q.move_date?.slice(0, 10);
  let route: StoredEstimate["route"];
  try {
    route = (await deps.routes.drive(
      q.origin,
      q.destination,
      moveDate ? sydneyMorning(moveDate) : undefined,
    )) ?? {
      ...mockRoute(q.origin, q.destination),
      warning: "route_not_found",
    };
  } catch (err) {
    route = {
      ...mockRoute(q.origin, q.destination),
      warning: `route_failed: ${err instanceof Error ? err.message : "unknown"}`,
    };
  }

  const estimate = estimateMove({
    volume: analysis.volume,
    originAccess: q.origin_access,
    destinationAccess: q.destination_access,
    travelMinutes: route.durationMinutes,
    specials: (q.special_items ?? []).map((s) => s.type),
    rates: {
      hourlyRateCents: q.hourly_rate_cents,
      fixedFeeCents: q.fixed_fee_cents,
      extraManHourlyCents: q.extra_man_hourly_cents,
    },
  });
  return { ...estimate, route, computedAt: new Date().toISOString() };
}
