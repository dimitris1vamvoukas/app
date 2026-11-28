import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "./helpers/db";
import type { Database } from "@/lib/db/database";
import type { SeedIds } from "../../scripts/seed-data";

let db: Database;
let ids: SeedIds;

beforeAll(async () => {
  ({ db, ids } = await testDb());
});
afterAll(async () => {
  await db?.close();
});

describe("tenant isolation (RLS)", () => {
  it("a company user only sees their own quotes", async () => {
    const rows = await db.asUser(ids.userA, (tx) =>
      tx.query<{ id: string; company_id: string }>("select id, company_id from public.quotes"),
    );
    expect(rows.map((r) => r.id)).toEqual([ids.quoteA]);
  });

  it("company A cannot read company B data by id, in any table", async () => {
    await db.asUser(ids.userA, async (tx) => {
      expect(await tx.query("select * from public.quotes where id = $1", [ids.quoteB])).toHaveLength(0);
      expect(await tx.query("select * from public.companies where id = $1", [ids.companyB])).toHaveLength(0);
      expect(
        await tx.query("select * from public.settings where company_id = $1", [ids.companyB]),
      ).toHaveLength(0);
      expect(
        await tx.query("select * from public.volume_table where company_id = $1", [ids.companyB]),
      ).toHaveLength(0);
      expect(await tx.query("select * from public.rooms where quote_id = $1", [ids.quoteB])).toHaveLength(0);
      expect(await tx.query("select * from public.items where quote_id = $1", [ids.quoteB])).toHaveLength(0);
      expect(
        await tx.query("select * from public.members where company_id = $1", [ids.companyB]),
      ).toHaveLength(0);
    });
  });

  it("company A cannot update or delete company B rows", async () => {
    const updated = await db.asUser(ids.userA, (tx) =>
      tx.query("update public.quotes set customer_name = 'hacked' where id = $1 returning id", [ids.quoteB]),
    );
    expect(updated).toHaveLength(0);
    const deleted = await db.asUser(ids.userA, (tx) =>
      tx.query("delete from public.items where quote_id = $1 returning id", [ids.quoteB]),
    );
    expect(deleted).toHaveLength(0);
    const [row] = await db.asSystem((tx) =>
      tx.query<{ customer_name: string }>("select customer_name from public.quotes where id = $1", [
        ids.quoteB,
      ]),
    );
    expect(row?.customer_name).toBe("Jordan Smith");
  });

  it("company A cannot insert rows into company B", async () => {
    await expect(
      db.asUser(ids.userA, (tx) =>
        tx.query(
          `insert into public.quotes (company_id, reference, customer_name, customer_phone, token_hash, token_expires_at)
           values ($1, 'X', 'x', '+61400000000', 'h', now())`,
          [ids.companyB],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("child rows cannot be attached to another tenant's company_id", async () => {
    // A user tries to insert an item under their own quote but claiming company B: trigger overrides it.
    const [item] = await db.asUser(ids.userA, (tx) =>
      tx.query<{ company_id: string }>(
        `insert into public.items (room_id, quote_id, company_id, label, quantity, source)
         values ($1, $2, $3, 'Box', 1, 'company') returning company_id`,
        [ids.roomA, ids.quoteA, ids.companyB],
      ),
    );
    expect(item?.company_id).toBe(ids.companyA);
  });

  it("a customer token context only sees its own quote", async () => {
    await db.asCustomer(ids.quoteA, async (tx) => {
      expect((await tx.query("select id from public.quotes")).length).toBe(1);
      expect(await tx.query("select * from public.quotes where id = $1", [ids.quoteB])).toHaveLength(0);
      expect(await tx.query("select * from public.rooms where quote_id = $1", [ids.quoteB])).toHaveLength(0);
    });
    // settings are never visible to customers (no grant locally; RLS has no anon policy on Supabase)
    const settings = await db
      .asCustomer(ids.quoteA, (tx) => tx.query("select * from public.settings"))
      .catch((e: Error) => e);
    if (settings instanceof Error) expect(settings.message).toMatch(/permission denied/);
    else expect(settings).toHaveLength(0);
  });

  it("a customer cannot change protected quote columns", async () => {
    await expect(
      db.asCustomer(ids.quoteA, (tx) =>
        tx.query("update public.quotes set status = 'approved' where id = $1", [ids.quoteA]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.asCustomer(ids.quoteA, (tx) =>
        tx.query("update public.quotes set final = '{}'::jsonb where id = $1", [ids.quoteA]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("a customer cannot write after the link expires", async () => {
    await db.asSystem((tx) =>
      tx.query("update public.quotes set token_expires_at = now() - interval '1 minute' where id = $1", [
        ids.quoteA,
      ]),
    );
    await expect(
      db.asCustomer(ids.quoteA, (tx) =>
        tx.query("insert into public.rooms (quote_id, company_id, name) values ($1, $2, 'Garage')", [
          ids.quoteA,
          ids.companyA,
        ]),
      ),
    ).rejects.toThrow(/row-level security/);
    await db.asSystem((tx) =>
      tx.query("update public.quotes set token_expires_at = now() + interval '14 days' where id = $1", [
        ids.quoteA,
      ]),
    );
  });

  it("members cannot change their own plan or Stripe fields (billing is server-only)", async () => {
    await expect(
      db.asUser(ids.userA, (tx) =>
        tx.query("update public.companies set plan = 'enterprise' where id = $1", [ids.companyA]),
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.asUser(ids.userA, (tx) =>
        tx.query("update public.companies set trial_ends_at = now() + interval '10 years' where id = $1", [
          ids.companyA,
        ]),
      ),
    ).rejects.toThrow(/permission denied/);
    const renamed = await db.asUser(ids.userA, (tx) =>
      tx.query("update public.companies set name = 'Renamed Co' where id = $1 returning id", [ids.companyA]),
    );
    expect(renamed).toHaveLength(1);
  });

  it("members cannot change their usage counters", async () => {
    await expect(
      db.asUser(ids.userA, (tx) =>
        tx.query("delete from public.usage where company_id = $1", [ids.companyA]),
      ),
    ).rejects.toThrow(/permission denied/);
  });

  it("customers only see the company's name and logo, not its billing fields", async () => {
    const rows = await db.asCustomer(ids.quoteA, (tx) =>
      tx.query("select id, name, logo_path from public.companies"),
    );
    expect(rows).toHaveLength(1);
    await expect(
      db.asCustomer(ids.quoteA, (tx) => tx.query("select stripe_customer_id from public.companies")),
    ).rejects.toThrow(/permission denied/);
  });

  it("server-only tables are not reachable by API roles", async () => {
    for (const table of ["stripe_events", "schema_migrations"]) {
      await expect(db.asUser(ids.userA, (tx) => tx.query(`select * from public.${table}`))).rejects.toThrow(
        /permission denied/,
      );
      await expect(
        db.asCustomer(ids.quoteA, (tx) => tx.query(`select * from public.${table}`)),
      ).rejects.toThrow(/permission denied/);
    }
  });
});
