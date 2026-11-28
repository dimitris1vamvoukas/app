import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "./helpers/db";
import type { Database } from "@/lib/db/database";
import type { SeedIds } from "../../scripts/seed-data";
import { SEED } from "../../scripts/seed-data";
import {
  buildRequestSms,
  createQuoteRequest,
  customerLink,
  LINK_TTL_DAYS,
  resolveCustomerToken,
} from "@/lib/server/requests";
import { generateToken, TOKEN_PATTERN } from "@/lib/tokens";
import { formatAuMobile, normaliseAuMobile } from "@/lib/phone";

let db: Database;
let ids: SeedIds;
beforeAll(async () => {
  ({ db, ids } = await testDb());
});
afterAll(async () => {
  await db?.close();
});

describe("customer links", () => {
  it("tokens are 256-bit, URL-safe and unique", () => {
    const tokens = new Set(Array.from({ length: 1000 }, generateToken));
    expect(tokens.size).toBe(1000);
    for (const tok of tokens) expect(tok).toMatch(TOKEN_PATTERN);
  });

  it("a new request resolves while valid and expires after 14 days", async () => {
    const now = new Date("2026-03-01T00:00:00Z");
    const req = await createQuoteRequest(
      db,
      { userId: ids.userA, companyId: ids.companyA },
      { customerName: "Alex Nguyen", customerPhone: "+61412000111", customerEmail: null },
      now,
    );
    expect(req.reference).toBe("Q-1002");
    expect(req.expiresAt.getTime() - now.getTime()).toBe(LINK_TTL_DAYS * 86400_000);

    const ok = await resolveCustomerToken(db, req.token, new Date("2026-03-14T23:59:00Z"));
    expect(ok).toMatchObject({ status: "ok", quoteId: req.quoteId, companyId: ids.companyA });

    const expired = await resolveCustomerToken(db, req.token, new Date("2026-03-15T00:00:01Z"));
    expect(expired.status).toBe("expired");
  });

  it("only the hash is stored, never the token", async () => {
    const req = await createQuoteRequest(
      db,
      { userId: ids.userA, companyId: ids.companyA },
      { customerName: "Sam Lee", customerPhone: "+61412000222", customerEmail: null },
    );
    const rows = await db.asSystem((tx) =>
      tx.query("select * from public.quotes where id = $1", [req.quoteId]),
    );
    expect(JSON.stringify(rows)).not.toContain(req.token);
  });

  it.each([
    ["empty", ""],
    ["too short", "abc"],
    ["wrong charset", "!".repeat(43)],
    ["sql-ish", "' or 1=1 --aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
    ["unknown but well-formed", generateToken()],
    ["one character changed", SEED.quoteTokenA.slice(0, -1) + "B"],
  ])("rejects an invalid token (%s)", async (_label, token) => {
    expect(await resolveCustomerToken(db, token)).toEqual({ status: "invalid" });
  });

  it("the seeded token is valid and maps to its own company only", async () => {
    const r = await resolveCustomerToken(db, SEED.quoteTokenB);
    expect(r).toMatchObject({ status: "ok", quoteId: ids.quoteB, companyId: ids.companyB });
  });

  it("a link marked expired by the company does not work", async () => {
    const req = await createQuoteRequest(
      db,
      { userId: ids.userA, companyId: ids.companyA },
      { customerName: "Kim", customerPhone: "+61412000333", customerEmail: null },
    );
    await db.asSystem((tx) =>
      tx.query("update public.quotes set status = 'expired' where id = $1", [req.quoteId]),
    );
    expect((await resolveCustomerToken(db, req.token)).status).toBe("expired");
  });

  it("company B cannot create a request for company A", async () => {
    await expect(
      createQuoteRequest(
        db,
        { userId: ids.userB, companyId: ids.companyA },
        { customerName: "X", customerPhone: "+61412000444", customerEmail: null },
      ),
    ).rejects.toThrow(/row-level security/);
  });
});

describe("SMS body", () => {
  it("fills placeholders with the first name and always includes the link", () => {
    const link = customerLink("https://app.example.com/", "tok");
    expect(link).toBe("https://app.example.com/q/tok");
    expect(
      buildRequestSms("Hi {customer_name}, {company_name}: {link}", {
        customerName: "Jordan Smith",
        companyName: "Acme",
        link,
      }),
    ).toBe("Hi Jordan, Acme: https://app.example.com/q/tok");
    expect(buildRequestSms("Hello from us!", { customerName: "J", companyName: "A", link })).toBe(
      "Hello from us! https://app.example.com/q/tok",
    );
  });
});

describe("AU mobile numbers", () => {
  it.each([
    ["0412 345 678", "+61412345678"],
    ["+61 412 345 678", "+61412345678"],
    ["61412345678", "+61412345678"],
    ["(04) 1234-5678", "+61412345678"],
  ])("%s → %s", (input, out) => expect(normaliseAuMobile(input)).toBe(out));
  it.each(["02 9876 5432", "12345", "+1 415 555 0100", ""])("rejects %s", (input) =>
    expect(normaliseAuMobile(input)).toBeNull(),
  );
  it("formats for display", () => expect(formatAuMobile("+61412345678")).toBe("0412 345 678"));
});
