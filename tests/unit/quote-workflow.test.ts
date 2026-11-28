import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "./helpers/db";
import type { Database } from "@/lib/db/database";
import { SEED, type SeedIds } from "../../scripts/seed-data";
import { approveQuote, buildPdfData, sendQuote } from "@/lib/server/quote-workflow";
import { listQuotes, QuoteError, saveFinal } from "@/lib/server/quotes";
import { renderQuotePdf } from "@/lib/pdf/quote-pdf";
import { resolveCustomerToken } from "@/lib/server/requests";
import { notifyCompanyNewQuote } from "@/lib/server/notify";

let db: Database;
let ids: SeedIds;
const files = new Map<string, Buffer>();
const storage = {
  get: async (p: string) => files.get(p) ?? null,
  put: async (p: string, b: Buffer) => void files.set(p, b),
  signedUrl: async (p: string) => `/signed/${p}`,
};
const sent: { channel: string; to: string; body: string; attachments?: number }[] = [];
const sms = {
  kind: "mock" as const,
  send: async (to: string, body: string) => (sent.push({ channel: "sms", to, body }), { id: "s" }),
};
const email = {
  kind: "mock" as const,
  send: async (m: { to: string; text: string; attachments?: unknown[] }) => (
    sent.push({ channel: "email", to: m.to, body: m.text, attachments: m.attachments?.length }),
    { id: "e" }
  ),
};
const memberA = () => ({ userId: ids.userA, companyId: ids.companyA });
const final = { hours: 4, men: 2, truck: "4.5 tonne truck", priceCents: 75000, notes: "Includes wrapping." };

beforeAll(async () => {
  ({ db, ids } = await testDb());
  await db.asSystem((tx) =>
    tx.query(
      `update public.quotes set status = 'pending_review', customer_email = 'jordan@example.com',
         analysis = '{"volume":{"expectedM3":12.5,"minM3":10,"maxM3":15,"extraMinutes":0,"boxesUsed":0,"byRoom":[]},"warnings":[],"audio":null,"ai":{"provider":"mock","model":"m","costUsd":0,"latencyMs":0,"calls":0},"analysedAt":"2026-01-01"}'::jsonb
       where id = $1`,
      [ids.quoteA],
    ),
  );
});
afterAll(async () => {
  await db?.close();
});

describe("company quote workflow", () => {
  it("lists only the company's quotes and supports search", async () => {
    const all = await listQuotes(db, memberA(), {});
    expect(all.map((q) => q.id)).toEqual([ids.quoteA]);
    expect(await listQuotes(db, memberA(), { q: "Jordan" })).toHaveLength(1);
    expect(await listQuotes(db, memberA(), { q: "nobody" })).toHaveLength(0);
    expect(await listQuotes(db, memberA(), { q: "100%_" })).toHaveLength(0); // wildcards are escaped
    expect(await listQuotes(db, memberA(), { status: "sent" })).toHaveLength(0);
  });

  it("renders a branded PDF with the estimate note", async () => {
    const data = await buildPdfData({ db, storage }, memberA(), ids.quoteA, final);
    expect(data.company.name).toBe(SEED.companyA.name);
    expect(data.priceCents).toBe(75000);
    expect(data.hourlyRateCents).toBe(15000);
    const pdf = await renderQuotePdf(data);
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1500);
  });

  it("another company can neither approve nor send this quote", async () => {
    const memberB = { userId: ids.userB, companyId: ids.companyB };
    await expect(approveQuote({ db, storage }, memberB, ids.quoteA, final)).rejects.toBeInstanceOf(
      QuoteError,
    );
    await expect(saveFinal(db, memberB, ids.quoteA, final)).rejects.toBeInstanceOf(QuoteError);
    // Even with company A's id the RLS context of user B sees nothing
    await expect(
      approveQuote({ db, storage }, { userId: ids.userB, companyId: ids.companyA }, ids.quoteA, final),
    ).rejects.toBeInstanceOf(QuoteError);
  });

  it("can't send before approving", async () => {
    await expect(
      sendQuote({ db, storage, sms, email, appUrl: "https://app.example.com" }, memberA(), ids.quoteA),
    ).rejects.toMatchObject({ code: "not_approved" });
  });

  it("approve stores the PDF; send rotates the link and texts + emails the customer", async () => {
    const { pdfPath } = await approveQuote({ db, storage }, memberA(), ids.quoteA, final);
    expect(files.get(pdfPath)?.subarray(0, 5).toString()).toBe("%PDF-");
    const [q] = await db.asSystem((tx) =>
      tx.query<{ status: string; final: unknown }>("select status, final from public.quotes where id = $1", [
        ids.quoteA,
      ]),
    );
    expect(q).toMatchObject({ status: "approved", final });

    const res = await sendQuote(
      { db, storage, sms, email, appUrl: "https://app.example.com" },
      memberA(),
      ids.quoteA,
    );
    expect(res).toMatchObject({ smsSent: true, emailSent: true });
    expect(sent.find((s) => s.channel === "sms")?.body).toContain(res.link);
    expect(sent.find((s) => s.channel === "email")).toMatchObject({
      to: "jordan@example.com",
      attachments: 1,
    });

    // Old photo link no longer works; the new link does, for 30 days
    expect((await resolveCustomerToken(db, SEED.quoteTokenA)).status).toBe("invalid");
    const newToken = res.link.split("/q/")[1]!;
    const r = await resolveCustomerToken(db, newToken);
    expect(r).toMatchObject({ status: "ok", quoteStatus: "sent" });
    if (r.status === "ok") expect(r.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 86400_000);
  });

  it("notifies the company when a new quote is ready", async () => {
    await db.asSystem((tx) =>
      tx.query("update public.settings set notify_phone = '0412 000 999' where company_id = $1", [
        ids.companyA,
      ]),
    );
    sent.length = 0;
    const r = await notifyCompanyNewQuote({ db, sms, email, appUrl: "https://app.example.com" }, ids.quoteA);
    expect(r).toEqual({ email: true, sms: true });
    expect(sent.find((s) => s.channel === "email")?.to).toBe(SEED.companyA.email);
    expect(sent.find((s) => s.channel === "sms")).toMatchObject({ to: "+61412000999" });
    expect(sent[0]!.body).toContain(`/app/quotes/${ids.quoteA}`);
  });
});
