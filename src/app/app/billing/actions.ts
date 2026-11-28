"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { requireMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { billing } from "@/lib/billing/provider";

const planSchema = z.enum(["basic", "pro", "enterprise"]);

/** Mock billing must never be usable on a real deployment (it would hand out free plans). */
export async function mockBillingAllowed() {
  if (billing().kind !== "mock") return false;
  return (
    process.env.NODE_ENV !== "production" || process.env.E2E === "1" || process.env.ALLOW_MOCK_BILLING === "1"
  );
}

export async function checkoutAction(form: FormData) {
  const member = await requireMember();
  const plan = planSchema.parse(form.get("plan"));
  const database = await db();
  const [c] = await database.asUser(member.userId, (tx) =>
    tx.query<{ name: string; stripe_customer_id: string | null }>(
      "select name, stripe_customer_id from public.companies where id = $1",
      [member.companyId],
    ),
  );
  if (!c) redirect("/app/billing");
  const base = env().APP_URL.replace(/\/$/, "");
  const provider = billing();
  if (provider.kind === "mock" && !(await mockBillingAllowed()))
    redirect("/app/billing?error=billing_not_configured");
  const { url } = await provider.createCheckout({
    companyId: member.companyId,
    companyName: c.name,
    email: member.email,
    plan,
    stripeCustomerId: c.stripe_customer_id,
    successUrl: `${base}/app/billing?activated=${plan}`,
    cancelUrl: `${base}/app/billing`,
  });
  redirect(url);
}

export async function portalAction() {
  const member = await requireMember();
  const database = await db();
  const [c] = await database.asUser(member.userId, (tx) =>
    tx.query<{ stripe_customer_id: string | null }>(
      "select stripe_customer_id from public.companies where id = $1",
      [member.companyId],
    ),
  );
  if (!c?.stripe_customer_id) redirect("/app/billing");
  const { url } = await billing().createPortal(
    c.stripe_customer_id,
    `${env().APP_URL.replace(/\/$/, "")}/app/billing`,
  );
  redirect(url);
}

/** Local/test only: simulates the webhook Stripe would send after a successful checkout. */
export async function mockActivateAction(form: FormData) {
  const member = await requireMember();
  if (!(await mockBillingAllowed())) redirect("/app/billing");
  const plan = planSchema.parse(form.get("plan"));
  const database = await db();
  await database.asSystem((tx) =>
    tx.query(
      `update public.companies set plan = $2, subscription_status = 'active',
         stripe_customer_id = coalesce(stripe_customer_id, 'cus_mock_' || replace(id::text, '-', '')),
         current_period_end = now() + interval '7 days' where id = $1`,
      [member.companyId, plan],
    ),
  );
  redirect(`/app/billing?activated=${plan}`);
}
