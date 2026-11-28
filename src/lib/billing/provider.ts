import Stripe from "stripe";
import { env } from "@/lib/env";
import type { PaidPlan } from "./plans";

export interface CheckoutInput {
  companyId: string;
  companyName: string;
  email: string;
  plan: PaidPlan;
  stripeCustomerId: string | null;
  successUrl: string;
  cancelUrl: string;
}

export interface BillingProvider {
  readonly kind: "stripe" | "mock";
  createCheckout(input: CheckoutInput): Promise<{ url: string }>;
  createPortal(stripeCustomerId: string, returnUrl: string): Promise<{ url: string }>;
  /** Enterprise extras, reported to a Stripe meter ($2 each). */
  reportOverage(stripeCustomerId: string, quantity: number): Promise<void>;
}

export const OVERAGE_METER_EVENT = "quote_overage";

function priceIds() {
  const e = env();
  return {
    basic: e.STRIPE_PRICE_BASIC,
    pro: e.STRIPE_PRICE_PRO,
    enterprise: e.STRIPE_PRICE_ENTERPRISE,
    overage: e.STRIPE_PRICE_ENTERPRISE_OVERAGE,
  };
}

export function stripeClient(secretKey: string) {
  return new Stripe(secretKey, { maxNetworkRetries: 2, timeout: 20_000, appInfo: { name: "MoveQuote" } });
}

/** Maps a Stripe price id back to our plan (used by webhooks). */
export function planForPrice(priceId: string | null | undefined): PaidPlan | null {
  if (!priceId) return null;
  const p = priceIds();
  if (priceId === p.basic) return "basic";
  if (priceId === p.pro) return "pro";
  if (priceId === p.enterprise) return "enterprise";
  return null;
}

function stripeBilling(secretKey: string): BillingProvider {
  const stripe = stripeClient(secretKey);
  return {
    kind: "stripe",
    async createCheckout(input) {
      const p = priceIds();
      const price = p[input.plan];
      if (!price) throw new Error(`Stripe price for ${input.plan} is not configured`);
      const taxRate = env().STRIPE_TAX_RATE_GST;
      const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = [
        { price, quantity: 1, ...(taxRate ? { tax_rates: [taxRate] } : {}) },
      ];
      if (input.plan === "enterprise" && p.overage) lineItems.push({ price: p.overage }); // metered: no quantity
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        line_items: lineItems,
        customer: input.stripeCustomerId ?? undefined,
        customer_email: input.stripeCustomerId ? undefined : input.email,
        client_reference_id: input.companyId,
        metadata: { company_id: input.companyId, plan: input.plan },
        subscription_data: { metadata: { company_id: input.companyId, plan: input.plan } },
        billing_address_collection: "required",
        tax_id_collection: { enabled: true }, // ABN for tax invoices
        currency: "aud",
        success_url: input.successUrl,
        cancel_url: input.cancelUrl,
      });
      if (!session.url) throw new Error("Stripe did not return a checkout URL");
      return { url: session.url };
    },
    async createPortal(customer, returnUrl) {
      const s = await stripe.billingPortal.sessions.create({ customer, return_url: returnUrl });
      return { url: s.url };
    },
    async reportOverage(customer, quantity) {
      await stripe.billing.meterEvents.create({
        event_name: OVERAGE_METER_EVENT,
        payload: { stripe_customer_id: customer, value: String(quantity) },
      });
    },
  };
}

/** Mock: "checkout" goes to a local page that activates the plan immediately. */
const mockBilling: BillingProvider = {
  kind: "mock",
  async createCheckout(input) {
    const u = new URL(input.successUrl);
    return {
      url: `/app/billing/mock-checkout?plan=${input.plan}&return=${encodeURIComponent(u.pathname + u.search)}`,
    };
  },
  async createPortal(_customer, returnUrl) {
    return { url: returnUrl };
  },
  async reportOverage() {
    // nothing to bill locally; overage is still counted in public.usage
  },
};

export function billing(): BillingProvider {
  const key = env().STRIPE_SECRET_KEY;
  return key ? stripeBilling(key) : mockBilling;
}
