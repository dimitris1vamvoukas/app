import { afterAll, beforeAll, describe, expect, it } from "vitest";
import Stripe from "stripe";
import { testDb } from "./helpers/db";
import type { Database } from "@/lib/db/database";
import type { SeedIds } from "../../scripts/seed-data";
import { decideAllowance, recordQuoteUsage, usedThisWeek, weekStart } from "@/lib/billing/usage";
import { effectivePlan, PLAN_FEATURES, trialDaysLeft } from "@/lib/billing/plans";
import { handleStripeEvent, verifyStripeEvent } from "@/lib/billing/webhooks";
import { resetEnvCache } from "@/lib/env";

const SECRET = "whsec_test_secret_for_unit_tests";
const stripe = new Stripe("sk_test_dummy");

function signed(event: object, secret = SECRET, timestamp?: number) {
  const payload = JSON.stringify(event);
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret, timestamp });
  return { payload, header };
}

function event(
  type: string,
  object: Record<string, unknown>,
  id = `evt_${Math.random().toString(36).slice(2)}`,
) {
  return {
    id,
    object: "event",
    type,
    api_version: "2026-01-01",
    created: Math.floor(Date.now() / 1000),
    data: { object },
  };
}

let db: Database;
let ids: SeedIds;

beforeAll(async () => {
  process.env.STRIPE_PRICE_BASIC = "price_basic_test";
  process.env.STRIPE_PRICE_PRO = "price_pro_test";
  process.env.STRIPE_PRICE_ENTERPRISE = "price_ent_test";
  resetEnvCache();
  ({ db, ids } = await testDb());
});
afterAll(async () => {
  await db?.close();
  resetEnvCache();
});

const setPlan = (plan: string, status = "active", companyId = ids.companyA) =>
  db.asSystem((tx) =>
    tx.query("update public.companies set plan = $2, subscription_status = $3 where id = $1", [
      companyId,
      plan,
      status,
    ]),
  );
const clearUsage = () => db.asSystem((tx) => tx.query("delete from public.usage"));

describe("plan limits (pure)", () => {
  it.each([
    ["basic", 19, true, false],
    ["basic", 20, false, false],
    ["pro", 59, true, false],
    ["pro", 60, false, false],
    ["enterprise", 149, true, false],
    ["enterprise", 150, true, true],
    ["enterprise", 400, true, true],
    ["trial", 59, true, false],
    ["none", 0, false, false],
  ] as const)("%s with %d used → allowed=%s overage=%s", (plan, used, allowed, overage) => {
    const a = decideAllowance(plan, used);
    expect(a.allowed).toBe(allowed);
    expect(a.overage).toBe(overage);
  });

  it("plan features match the pricing page", () => {
    expect(PLAN_FEATURES.basic).toMatchObject({
      weeklyQuotes: 20,
      customLogo: false,
      photoRetentionDays: 30,
    });
    expect(PLAN_FEATURES.pro).toMatchObject({ weeklyQuotes: 60, customLogo: true, photoRetentionDays: 365 });
    expect(PLAN_FEATURES.enterprise).toMatchObject({
      weeklyQuotes: 150,
      overageCents: 200,
      photoRetentionDays: 1095,
    });
  });

  it("trial ends after 14 days; inactive subscriptions stop working, past_due keeps a grace period", () => {
    const start = new Date("2026-03-01T00:00:00Z");
    const trialEndsAt = new Date(start.getTime() + 14 * 86400_000);
    expect(effectivePlan({ plan: "trial", subscriptionStatus: "trialing", trialEndsAt }, start)).toBe(
      "trial",
    );
    expect(trialDaysLeft(trialEndsAt, start)).toBe(14);
    expect(
      effectivePlan(
        { plan: "trial", subscriptionStatus: "trialing", trialEndsAt },
        new Date(trialEndsAt.getTime() + 1),
      ),
    ).toBe("none");
    expect(effectivePlan({ plan: "pro", subscriptionStatus: "past_due", trialEndsAt }, start)).toBe("pro");
    expect(effectivePlan({ plan: "pro", subscriptionStatus: "canceled", trialEndsAt }, start)).toBe("none");
    expect(effectivePlan({ plan: "pro", subscriptionStatus: "unpaid", trialEndsAt }, start)).toBe("none");
  });

  it("weeks start on Monday in Sydney time, across daylight saving", () => {
    // Sunday 23:30 Sydney (AEDT) is still the previous week; Monday 00:10 is the new one.
    expect(weekStart(new Date("2026-03-01T12:30:00Z"))).toBe("2026-02-23"); // Sun 1 Mar 23:30 AEDT
    expect(weekStart(new Date("2026-03-01T13:10:00Z"))).toBe("2026-03-02"); // Mon 2 Mar 00:10 AEDT
    expect(weekStart(new Date("2026-07-05T14:10:00Z"))).toBe("2026-07-06"); // Mon 6 Jul 00:10 AEST
  });
});

describe("plan limits (database)", () => {
  it("Basic: the 21st quote request of the week is refused, even when requests arrive at once", async () => {
    await clearUsage();
    await setPlan("basic");
    const results = await Promise.all(Array.from({ length: 25 }, () => recordQuoteUsage(db, ids.companyA)));
    expect(results.filter((r) => r.allowed)).toHaveLength(20);
    expect(results.filter((r) => !r.allowed).every((r) => r.reason === "limit_reached")).toBe(true);
    expect(await usedThisWeek(db, ids.companyA)).toBe(20);
  });

  it("Limits reset the next week", async () => {
    await clearUsage();
    await setPlan("basic");
    const monday = new Date("2026-03-02T01:00:00Z");
    const nextMonday = new Date("2026-03-09T01:00:00Z");
    for (let i = 0; i < 20; i++) await recordQuoteUsage(db, ids.companyA, monday);
    expect((await recordQuoteUsage(db, ids.companyA, monday)).allowed).toBe(false);
    expect((await recordQuoteUsage(db, ids.companyA, nextMonday)).allowed).toBe(true);
  });

  it("Enterprise: extras beyond 150 are allowed and counted as overage", async () => {
    await clearUsage();
    await setPlan("enterprise");
    for (let i = 0; i < 150; i++) await recordQuoteUsage(db, ids.companyA);
    const extra = await recordQuoteUsage(db, ids.companyA);
    expect(extra).toMatchObject({ allowed: true, overage: true });
    const [u] = await db.asSystem((tx) =>
      tx.query<{ quotes_count: number; overage_count: number }>(
        "select quotes_count, overage_count from public.usage where company_id = $1",
        [ids.companyA],
      ),
    );
    expect(u).toEqual({ quotes_count: 151, overage_count: 1 });
  });

  it("No plan (trial over): nothing can be created; other companies are unaffected", async () => {
    await clearUsage();
    await db.asSystem((tx) =>
      tx.query(
        "update public.companies set plan = 'trial', trial_ends_at = now() - interval '1 day' where id = $1",
        [ids.companyA],
      ),
    );
    expect(await recordQuoteUsage(db, ids.companyA)).toMatchObject({ allowed: false, reason: "no_plan" });
    expect((await recordQuoteUsage(db, ids.companyB)).allowed).toBe(true);
  });
});

describe("Stripe webhooks (test mode signatures)", () => {
  it("accepts a correctly signed event and rejects tampered, unsigned, wrong-secret or stale ones", () => {
    const e = event("invoice.paid", { id: "in_1", object: "invoice", customer: "cus_x" });
    const ok = signed(e);
    expect(verifyStripeEvent(ok.payload, ok.header, SECRET).id).toBe(e.id);
    expect(() => verifyStripeEvent(ok.payload.replace("cus_x", "cus_y"), ok.header, SECRET)).toThrow();
    expect(() => verifyStripeEvent(ok.payload, null, SECRET)).toThrow(/missing signature/);
    expect(() => verifyStripeEvent(ok.payload, signed(e, "whsec_other").header, SECRET)).toThrow();
    const stale = signed(e, SECRET, Math.floor(Date.now() / 1000) - 3600);
    expect(() => verifyStripeEvent(stale.payload, stale.header, SECRET)).toThrow();
  });

  it("checkout.session.completed activates the chosen plan and stores the Stripe ids", async () => {
    await setPlan("trial", "trialing");
    const e = event("checkout.session.completed", {
      id: "cs_1",
      object: "checkout.session",
      client_reference_id: ids.companyA,
      customer: "cus_A",
      subscription: "sub_A",
      metadata: { company_id: ids.companyA, plan: "pro" },
    });
    const { payload, header } = signed(e);
    expect(await handleStripeEvent(db, verifyStripeEvent(payload, header, SECRET))).toBe("processed");
    const [c] = await db.asSystem((tx) =>
      tx.query(
        "select plan, subscription_status, stripe_customer_id, stripe_subscription_id from public.companies where id = $1",
        [ids.companyA],
      ),
    );
    expect(c).toEqual({
      plan: "pro",
      subscription_status: "active",
      stripe_customer_id: "cus_A",
      stripe_subscription_id: "sub_A",
    });
  });

  it("is idempotent: the same event delivered twice is applied once", async () => {
    const e = event(
      "invoice.payment_failed",
      { id: "in_2", object: "invoice", customer: "cus_A" },
      "evt_dup_1",
    );
    const v = verifyStripeEvent(signed(e).payload, signed(e).header, SECRET);
    expect(await handleStripeEvent(db, v)).toBe("processed");
    await db.asSystem((tx) =>
      tx.query("update public.companies set subscription_status = 'active' where id = $1", [ids.companyA]),
    );
    expect(await handleStripeEvent(db, v)).toBe("duplicate");
    const [c] = await db.asSystem((tx) =>
      tx.query<{ subscription_status: string }>(
        "select subscription_status from public.companies where id = $1",
        [ids.companyA],
      ),
    );
    expect(c?.subscription_status).toBe("active");
  });

  it("subscription updates map the Stripe price to a plan; payment failure → past_due; deletion → no plan", async () => {
    const periodEnd = Math.floor(new Date("2026-04-07T00:00:00Z").getTime() / 1000);
    const sub = (status: string, price: string) => ({
      id: "sub_A",
      object: "subscription",
      customer: "cus_A",
      status,
      metadata: {},
      items: { object: "list", data: [{ id: "si_1", price: { id: price }, current_period_end: periodEnd }] },
    });
    await handleStripeEvent(
      db,
      verifyStripeEvent(
        ...signedArgs(event("customer.subscription.updated", sub("active", "price_ent_test"))),
      ),
    );
    let [c] = await db.asSystem((tx) =>
      tx.query<{ plan: string; current_period_end: Date }>(
        "select plan, current_period_end from public.companies where id = $1",
        [ids.companyA],
      ),
    );
    expect(c?.plan).toBe("enterprise");
    expect(new Date(c!.current_period_end).toISOString()).toBe("2026-04-07T00:00:00.000Z");

    await handleStripeEvent(
      db,
      verifyStripeEvent(
        ...signedArgs(event("invoice.payment_failed", { id: "in_3", object: "invoice", customer: "cus_A" })),
      ),
    );
    [c] = await db.asSystem((tx) =>
      tx.query("select plan, subscription_status from public.companies where id = $1", [ids.companyA]),
    );
    expect(c).toMatchObject({ plan: "enterprise", subscription_status: "past_due" });

    await handleStripeEvent(
      db,
      verifyStripeEvent(
        ...signedArgs(event("customer.subscription.deleted", sub("canceled", "price_ent_test"))),
      ),
    );
    [c] = await db.asSystem((tx) =>
      tx.query("select plan, subscription_status from public.companies where id = $1", [ids.companyA]),
    );
    expect(c).toMatchObject({ plan: "none", subscription_status: "canceled" });
  });

  it("ignores unrelated event types and unknown customers", async () => {
    expect(
      await handleStripeEvent(db, verifyStripeEvent(...signedArgs(event("charge.refunded", { id: "ch_1" })))),
    ).toBe("ignored");
    expect(
      await handleStripeEvent(
        db,
        verifyStripeEvent(
          ...signedArgs(event("invoice.paid", { id: "in_9", object: "invoice", customer: "cus_unknown" })),
        ),
      ),
    ).toBe("ignored");
  });
});

function signedArgs(e: object): [string, string, string] {
  const { payload, header } = signed(e);
  return [payload, header, SECRET];
}
