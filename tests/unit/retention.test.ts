import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "./helpers/db";
import type { Database } from "@/lib/db/database";
import type { SeedIds } from "../../scripts/seed-data";
import { purgeExpiredMedia } from "@/lib/retention/purge";
import { createQuoteRequest } from "@/lib/server/requests";
import { isRateLimited, rateLimit, resetRateLimits } from "@/lib/rate-limit";

let db: Database;
let ids: SeedIds;
const removed: string[] = [];
const storage = { remove: async (paths: string[]) => void removed.push(...paths) };

beforeAll(async () => {
  ({ db, ids } = await testDb());
});
afterAll(async () => {
  await db?.close();
});

async function photoAged(companyId: string, quoteId: string, roomId: string, daysAgo: number, name: string) {
  await db.asSystem(async (tx) => {
    await tx.query(
      "update public.quotes set submitted_at = now() - make_interval(days => $2) where id = $1",
      [quoteId, daysAgo],
    );
    await tx.query(
      `insert into public.photos (room_id, quote_id, company_id, storage_path, content_type, bytes)
       values ($1, $2, $3, $4, 'image/jpeg', 10)`,
      [roomId, quoteId, companyId, name],
    );
  });
}

describe("photo retention by plan", () => {
  it("Basic deletes photos after 30 days, Pro keeps them for a year; rows stay as 'deleted'", async () => {
    await db.asSystem((tx) =>
      tx.query("update public.companies set plan = 'basic', subscription_status = 'active' where id = $1", [
        ids.companyA,
      ]),
    );
    await db.asSystem((tx) =>
      tx.query("update public.companies set plan = 'pro', subscription_status = 'active' where id = $1", [
        ids.companyB,
      ]),
    );
    await photoAged(ids.companyA, ids.quoteA, ids.roomA, 31, "quotes/a/old.jpg");
    await photoAged(ids.companyB, ids.quoteB, ids.roomB, 31, "quotes/b/old.jpg");
    await db.asSystem((tx) =>
      tx.query(
        `insert into public.audio_notes (quote_id, company_id, storage_path, content_type, bytes, transcript)
         values ($1, $2, 'quotes/a/note.webm', 'audio/webm', 10, 'the sofa stays')`,
        [ids.quoteA, ids.companyA],
      ),
    );

    const r = await purgeExpiredMedia({ db, storage });
    expect(r.photosDeleted).toBe(1);
    expect(r.audioDeleted).toBe(1);
    expect(removed).toEqual(expect.arrayContaining(["quotes/a/old.jpg", "quotes/a/note.webm"]));
    expect(removed).not.toContain("quotes/b/old.jpg");
    const rows = await db.asSystem((tx) =>
      tx.query<{ storage_path: string; status: string }>("select storage_path, status from public.photos"),
    );
    expect(rows.find((p) => p.storage_path === "quotes/a/old.jpg")?.status).toBe("deleted");
    expect(rows.find((p) => p.storage_path === "quotes/b/old.jpg")?.status).not.toBe("deleted");

    // A year later the Pro photo goes too; running again is harmless.
    const later = new Date(Date.now() + 340 * 86400_000);
    expect((await purgeExpiredMedia({ db, storage }, later)).photosDeleted).toBe(1);
    expect((await purgeExpiredMedia({ db, storage }, later)).photosDeleted).toBe(0);
  });

  it("expires unanswered photo links past their 14 days", async () => {
    const { quoteId } = await createQuoteRequest(
      db,
      { userId: ids.userA, companyId: ids.companyA },
      { customerName: "Late Customer", customerPhone: "+61412121212", customerEmail: null },
      new Date(Date.now() - 15 * 86400_000),
    );
    const r = await purgeExpiredMedia({ db, storage });
    expect(r.quotesExpired).toBeGreaterThanOrEqual(1);
    const [q] = await db.asSystem((tx) =>
      tx.query<{ status: string }>("select status from public.quotes where id = $1", [quoteId]),
    );
    expect(q?.status).toBe("expired");
  });
});

describe("rate limiter", () => {
  it("allows up to the limit per window, then blocks; keys are independent", () => {
    resetRateLimits();
    for (let i = 0; i < 5; i++) expect(rateLimit("k", 5, 60_000).ok).toBe(true);
    const blocked = rateLimit("k", 5, 60_000);
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterMs).toBeGreaterThan(0);
    expect(isRateLimited("k", 5)).toBe(true);
    expect(rateLimit("other", 5, 60_000).ok).toBe(true);
  });

  it("resets after the window", () => {
    resetRateLimits();
    expect(rateLimit("w", 1, 1).ok).toBe(true);
    const until = Date.now() + 5;
    while (Date.now() < until) {
      // wait 5 ms
    }
    expect(rateLimit("w", 1, 1).ok).toBe(true);
  });
});
