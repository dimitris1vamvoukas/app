import type { Metadata } from "next";
import { requireMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { fill, t } from "@/lib/i18n";
import { formatCents } from "@/lib/format";
import {
  effectivePlan,
  trialDaysLeft,
  loadCompanyPlan,
  PLAN_FEATURES,
  PLAN_PRICES_CENTS,
  type PaidPlan,
} from "@/lib/billing/plans";
import { usedThisWeek } from "@/lib/billing/usage";
import { Alert, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { checkoutAction, portalAction } from "./actions";

export const metadata: Metadata = { title: t.billing.title };

const PAID: PaidPlan[] = ["basic", "pro", "enterprise"];

export default async function BillingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const member = await requireMember();
  const sp = await searchParams;
  const database = await db();
  const company = await loadCompanyPlan(database, member.companyId);
  const plan = effectivePlan(company);
  const used = await usedThisWeek(database, member.companyId);
  const f = PLAN_FEATURES[plan];
  const [c] = await database.asUser(member.userId, (tx) =>
    tx.query<{ stripe_customer_id: string | null }>(
      "select stripe_customer_id from public.companies where id = $1",
      [member.companyId],
    ),
  );
  const trialDays = trialDaysLeft(company.trialEndsAt);
  const activated = PAID.find((p) => p === sp.activated);

  return (
    <div className="flex flex-col gap-5">
      <h1 className="text-2xl font-semibold">{t.billing.title}</h1>
      {activated && (
        <Alert tone="success">{fill(t.billing.activated, { plan: t.billing.plans[activated] })}</Alert>
      )}
      {company.plan === "trial" && plan === "none" && <Alert tone="warning">{t.billing.trialEnded}</Alert>}
      {company.plan !== "trial" && plan === "none" && <Alert tone="warning">{t.billing.noPlan}</Alert>}
      {company.subscriptionStatus === "past_due" && <Alert tone="danger">{t.billing.pastDue}</Alert>}

      <Card>
        <CardContent className="flex flex-col gap-1 pt-5 text-sm" data-testid="billing-summary">
          <div className="text-base font-medium">
            {fill(t.billing.current, { plan: t.billing.plans[plan] })}
          </div>
          {plan === "trial" && <div>{fill(t.billing.trialLeft, { days: trialDays })}</div>}
          {plan !== "none" && (
            <div data-testid="usage">
              {fill(f.overageCents !== null ? t.billing.usageOverage : t.billing.usage, {
                used,
                limit: f.weeklyQuotes,
              })}
            </div>
          )}
          <div className="text-xs text-zinc-500">{t.billing.resets}</div>
          {c?.stripe_customer_id && (
            <form action={portalAction} className="mt-2">
              <Button type="submit" variant="outline" size="sm">
                {t.billing.manage}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {PAID.map((p) => (
          <Card key={p} data-testid={`plan-${p}`}>
            <CardHeader>
              <CardTitle>{t.billing.plans[p]}</CardTitle>
              <div className="text-2xl font-bold">
                {p === "enterprise" && (
                  <span className="mr-1 text-sm font-normal text-zinc-500">{t.billing.from}</span>
                )}
                {formatCents(PLAN_PRICES_CENTS[p], { whole: true })}
                <span className="text-sm font-normal text-zinc-500"> {t.billing.perWeek}</span>
              </div>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <ul className="list-disc pl-5 text-sm text-zinc-700">
                {t.billing.features[p].map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
              {plan === p ? (
                <Button disabled variant="secondary">
                  {t.billing.currentPlan}
                </Button>
              ) : (
                <form action={checkoutAction}>
                  <input type="hidden" name="plan" value={p} />
                  <Button type="submit" className="w-full">
                    {fill(t.billing.choose, { plan: t.billing.plans[p] })}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
