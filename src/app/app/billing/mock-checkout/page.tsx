import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth/member";
import { fill, t } from "@/lib/i18n";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { mockActivateAction, mockBillingAllowed } from "../actions";

/** Stand-in for Stripe Checkout when no Stripe keys are configured (dev / e2e only). */
export default async function MockCheckoutPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  await requireMember();
  if (!(await mockBillingAllowed())) redirect("/app/billing");
  const plan = z.enum(["basic", "pro", "enterprise"]).safeParse((await searchParams).plan);
  if (!plan.success) redirect("/app/billing");
  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>{t.billing.mockTitle}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-sm text-zinc-600">
          {fill(t.billing.mockBody, { plan: t.billing.plans[plan.data] })}
        </p>
        <form action={mockActivateAction}>
          <input type="hidden" name="plan" value={plan.data} />
          <Button type="submit">{t.billing.mockConfirm}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
