import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { testDb } from "./helpers/db";
import type { Database } from "@/lib/db/database";
import type { SeedIds } from "../../scripts/seed-data";
import { loadCustomerQuote, respondToQuote } from "@/lib/server/customer-quote";

let db: Database;
let ids: SeedIds;
const sent: { channel: string; to: string; text: string }[] = [];
const deps = () => ({
  db,
  appUrl: "https://app.example.com",
  sms: {
    kind: "mock" as const,
    send: async (to: string, text: string) => (sent.push({ channel: "sms", to, text }), { id: "1" }),
  },
  email: {
    kind: "mock" as const,
    send: async (m: { to: string; subject: string; text: string }) => (
      sent.push({ channel: "email", to: m.to, text: m.subject }),
      { id: "1" }
    ),
  },
});
const final = { hours: 4, men: 3, truck: "6 tonne truck", priceCents: 97000, notes: "" };

async function setStatus(status: string) {
  await db.asSystem((tx) =>
    tx.query(
      "update public.quotes set status = $2, final = $3::jsonb, responded_at = null, response_note = null where id = $1",
      [ids.quoteA, status, JSON.stringify(final)],
    ),
  );
}

beforeEach(async () => {
  if (!db) ({ db, ids } = await testDb());
  sent.length = 0;
});
afterAll(async () => {
  await db?.close();
});

describe("customer accepts or declines", () => {
  it("only a sent quote is visible to the customer, with the hourly rate incl. extra men", async () => {
    await setStatus("approved");
    expect(await loadCustomerQuote(db, ids.quoteA)).toBeNull();
    await setStatus("sent");
    const q = await loadCustomerQuote(db, ids.quoteA);
    expect(q).toMatchObject({ status: "sent", hourlyRateCents: 15000 + 5500, fixedFeeCents: 15000, final });
  });

  it("accepting records the time, notifies the company, and can't be flipped afterwards", async () => {
    await setStatus("sent");
    const r = await respondToQuote(deps(), ids.quoteA, true, "");
    expect(r).toEqual({ ok: true, status: "accepted", changed: true });
    expect(sent.find((s) => s.channel === "email")?.text).toMatch(/Jordan Smith accepted quote Q-1001/);
    const again = await respondToQuote(deps(), ids.quoteA, false, "changed my mind");
    expect(again).toEqual({ ok: true, status: "accepted", changed: false });
    const [row] = await db.asSystem((tx) =>
      tx.query<{ status: string; responded_at: Date | null }>(
        "select status, responded_at from public.quotes where id = $1",
        [ids.quoteA],
      ),
    );
    expect(row?.status).toBe("accepted");
    expect(row?.responded_at).toBeInstanceOf(Date);
    expect(sent.filter((s) => s.channel === "email")).toHaveLength(1);
  });

  it("declining stores the customer's comment", async () => {
    await setStatus("sent");
    expect(await respondToQuote(deps(), ids.quoteA, false, "Found a cheaper option")).toMatchObject({
      status: "rejected",
    });
    const [row] = await db.asSystem((tx) =>
      tx.query<{ response_note: string }>("select response_note from public.quotes where id = $1", [
        ids.quoteA,
      ]),
    );
    expect(row?.response_note).toBe("Found a cheaper option");
    expect(sent.find((s) => s.channel === "email")?.text).toMatch(/declined/);
  });

  it("can't respond to a quote that hasn't been sent", async () => {
    await setStatus("pending_review");
    expect(await respondToQuote(deps(), ids.quoteA, true, "")).toEqual({ ok: false, error: "not_sent" });
  });
});
