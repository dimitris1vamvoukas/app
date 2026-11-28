import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "./helpers/db";
import type { Database } from "@/lib/db/database";
import type { SeedIds } from "../../scripts/seed-data";
import * as flow from "@/lib/server/customer-flow";
import { createQuoteRequest } from "@/lib/server/requests";

let db: Database;
let ids: SeedIds;
const noStorage = { signedUrl: async (p: string) => `/signed/${p}`, remove: async () => undefined };

beforeAll(async () => {
  ({ db, ids } = await testDb());
});
afterAll(async () => {
  await db?.close();
});

async function newQuote() {
  const r = await createQuoteRequest(
    db,
    { userId: ids.userA, companyId: ids.companyA },
    { customerName: "Casey Park", customerPhone: "+61412999000", customerEmail: null },
  );
  return r.quoteId;
}

describe("customer flow data rules", () => {
  it("saves progress and reads it back", async () => {
    const q = await newQuote();
    await flow.saveMove(db, q, {
      origin: { address: "1 A St, Ryde NSW 2112" },
      destination: { address: "2 B St, Hornsby NSW 2077" },
      moveDate: "2027-01-20",
    });
    await flow.setStep(db, q, "rooms");
    const roomId = await flow.addRoom(db, q, "Kitchen");
    expect(roomId).toBeTruthy();
    const state = await flow.loadCustomerState(db, noStorage, q);
    expect(state.step).toBe("rooms");
    expect(state.moveDate).toBe("2027-01-20");
    expect(state.rooms.map((r) => r.name)).toEqual(["Kitchen"]);
    expect(state.catalog.length).toBeGreaterThan(40);
  });

  it("limits the number of rooms", async () => {
    const q = await newQuote();
    for (let i = 0; i < flow.MAX_ROOMS; i++) expect(await flow.addRoom(db, q, `Room ${i}`)).toBeTruthy();
    expect(await flow.addRoom(db, q, "One too many")).toBeNull();
  });

  it("customer-added items are marked as customer items; customers cannot insert AI items", async () => {
    const q = await newQuote();
    const roomId = (await flow.addRoom(db, q, "Garage"))!;
    const itemId = await flow.addItem(db, q, {
      roomId,
      label: "Kayak",
      volumeKey: "other_large",
      quantity: 1,
    });
    const [row] = await db.asSystem((tx) =>
      tx.query<{ source: string; customer_edited: boolean }>(
        "select source, customer_edited from public.items where id = $1",
        [itemId],
      ),
    );
    expect(row).toEqual({ source: "customer", customer_edited: true });
    await expect(
      db.asCustomer(q, (tx) =>
        tx.query(
          "insert into public.items (room_id, quote_id, company_id, label, quantity, source) values ($1, $2, $3, 'x', 1, 'ai')",
          [roomId, q, ids.companyA],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("a customer cannot touch rooms of another quote", async () => {
    const q = await newQuote();
    await expect(
      db.asCustomer(q, (tx) =>
        tx.query(
          "insert into public.items (room_id, quote_id, company_id, label, quantity, source) values ($1, $2, $3, 'x', 1, 'customer')",
          [ids.roomB, ids.quoteB, ids.companyB],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    const rows = await db.asCustomer(q, (tx) =>
      tx.query("delete from public.rooms where id = $1 returning id", [ids.roomA]),
    );
    expect(rows).toHaveLength(0);
  });

  it("submission requires addresses, a photo and privacy consent, and only happens once", async () => {
    const q = await newQuote();
    expect(await flow.submitQuote(db, q, false)).toEqual({
      ok: false,
      missing: ["addresses", "photos", "privacy"],
    });
    await flow.saveMove(db, q, {
      origin: { address: "1 A St, Ryde" },
      destination: { address: "2 B St, Ryde" },
      moveDate: null,
    });
    const roomId = (await flow.addRoom(db, q, "Lounge"))!;
    await db.asSystem((tx) =>
      tx.query(
        `insert into public.photos (room_id, quote_id, company_id, storage_path, content_type, bytes)
         values ($1, $2, $3, 'quotes/x/y.jpg', 'image/jpeg', 100)`,
        [roomId, q, ids.companyA],
      ),
    );
    expect((await flow.submitQuote(db, q, false)).missing).toEqual(["privacy"]);
    expect(await flow.submitQuote(db, q, true)).toEqual({ ok: true, missing: [] });
    expect((await flow.submitQuote(db, q, true)).ok).toBe(false);
    // After submission the customer can no longer change anything
    await expect(flow.addRoom(db, q, "Late room")).rejects.toThrow(/row-level security/);
  });
});
