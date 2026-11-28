import Stripe from "stripe";
import type { Database } from "@/lib/db/database";
import { planForPrice } from "./provider";
import type { PaidPlan, PlanId } from "./plans";

/** Verifies the Stripe-Signature header (HMAC-SHA256 with the endpoint secret, 5-minute tolerance). */
export function verifyStripeEvent(rawBody: string, signature: string | null, secret: string): Stripe.Event {
  if (!signature) throw new Error("missing signature");
  // Signature verification is local; the API key is not used here.
  const stripe = new Stripe("sk_webhook_verification_only");
  return stripe.webhooks.constructEvent(rawBody, signature, secret, 300);
}

export type WebhookResult = "processed" | "duplicate" | "ignored";

const HANDLED = new Set([
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "invoice.payment_failed",
  "invoice.paid",
]);

function subscriptionPlan(sub: Stripe.Subscription): PaidPlan | null {
  for (const item of sub.items?.data ?? []) {
    const plan = planForPrice(item.price?.id);
    if (plan) return plan;
  }
  const meta = sub.metadata?.plan;
  return meta === "basic" || meta === "pro" || meta === "enterprise" ? meta : null;
}

function periodEnd(sub: Stripe.Subscription): Date | null {
  const end = sub.items?.data?.[0]?.current_period_end;
  return end ? new Date(end * 1000) : null;
}

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : (v?.id ?? null));

/**
 * Applies a verified Stripe event. Idempotent: each event id is processed once (Stripe retries deliveries).
 * The company is found by metadata.company_id (set at checkout) or by the Stripe customer id.
 */
export async function handleStripeEvent(database: Database, event: Stripe.Event): Promise<WebhookResult> {
  if (!HANDLED.has(event.type)) return "ignored";
  return database.asSystem(async (tx) => {
    const inserted = await tx.query(
      "insert into public.stripe_events (id, type) values ($1, $2) on conflict (id) do nothing returning id",
      [event.id, event.type],
    );
    if (!inserted.length) return "duplicate";

    const findCompany = async (companyId: string | null | undefined, customerId: string | null) => {
      if (companyId) {
        const [c] = await tx.query<{ id: string }>("select id from public.companies where id::text = $1", [
          companyId,
        ]);
        if (c) return c.id;
      }
      if (customerId) {
        const [c] = await tx.query<{ id: string }>(
          "select id from public.companies where stripe_customer_id = $1",
          [customerId],
        );
        if (c) return c.id;
      }
      return null;
    };

    switch (event.type) {
      case "checkout.session.completed": {
        const s = event.data.object as Stripe.Checkout.Session;
        const companyId = await findCompany(
          s.metadata?.company_id ?? s.client_reference_id,
          idOf(s.customer),
        );
        if (!companyId) return "ignored";
        const plan = s.metadata?.plan as PaidPlan | undefined;
        await tx.query(
          `update public.companies set stripe_customer_id = coalesce($2, stripe_customer_id),
             stripe_subscription_id = coalesce($3, stripe_subscription_id),
             plan = coalesce($4, plan), subscription_status = 'active' where id = $1`,
          [companyId, idOf(s.customer), idOf(s.subscription), plan ?? null],
        );
        return "processed";
      }
      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        const companyId = await findCompany(sub.metadata?.company_id, idOf(sub.customer));
        if (!companyId) return "ignored";
        const deleted = event.type === "customer.subscription.deleted" || sub.status === "canceled";
        const plan: PlanId | null = deleted ? "none" : subscriptionPlan(sub);
        await tx.query(
          `update public.companies set plan = coalesce($2, plan), subscription_status = $3,
             stripe_customer_id = coalesce(stripe_customer_id, $4), stripe_subscription_id = $5,
             current_period_end = $6 where id = $1`,
          [
            companyId,
            plan,
            deleted ? "canceled" : sub.status,
            idOf(sub.customer),
            deleted ? null : sub.id,
            periodEnd(sub),
          ],
        );
        return "processed";
      }
      case "invoice.payment_failed":
      case "invoice.paid": {
        const inv = event.data.object as Stripe.Invoice;
        const companyId = await findCompany(null, idOf(inv.customer));
        if (!companyId) return "ignored";
        await tx.query(
          "update public.companies set subscription_status = $2 where id = $1 and plan not in ('trial', 'none')",
          [companyId, event.type === "invoice.paid" ? "active" : "past_due"],
        );
        return "processed";
      }
      default:
        return "ignored";
    }
  });
}
