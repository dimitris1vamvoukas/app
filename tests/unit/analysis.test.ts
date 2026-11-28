import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDb } from "./helpers/db";
import type { Database } from "@/lib/db/database";
import type { SeedIds } from "../../scripts/seed-data";
import { analyseQuote, type QuoteAnalysis } from "@/lib/analysis/analyse-quote";
import { buildEstimate, type StoredEstimate } from "@/lib/analysis/estimate";
import { mockRoute } from "@/lib/services/routes";
import { mockProvider } from "@/lib/ai/providers/mock";
import { photoMetrics } from "@/lib/images/process";
import * as flow from "@/lib/server/customer-flow";
import { createQuoteRequest } from "@/lib/server/requests";

let db: Database;
let ids: SeedIds;
const files = new Map<string, Buffer>();
const store = { get: async (p: string) => files.get(p) ?? null };

beforeAll(async () => {
  ({ db, ids } = await testDb());
});
afterAll(async () => {
  await db?.close();
});

async function addPhoto(quoteId: string, roomId: string, fixture: string) {
  const jpeg = await readFile(`tests/fixtures/photos/${fixture}`);
  const m = await photoMetrics(jpeg);
  const path = `quotes/${quoteId}/${roomId}/${fixture}-${files.size}.jpg`;
  files.set(path, jpeg);
  await db.asSystem(async (tx) => {
    await tx.query(
      `insert into public.photos (room_id, quote_id, company_id, storage_path, content_type, bytes, blur_score, phash)
       select $1, $2, company_id, $3, 'image/jpeg', $4, $5, $6 from public.quotes where id = $2`,
      [roomId, quoteId, path, jpeg.length, m.blurScore, m.phash],
    );
    await tx.query("update public.rooms set photos_version = photos_version + 1 where id = $1", [roomId]);
  });
}

describe("quote analysis pipeline", () => {
  it("filters bad photos, detects, applies the voice note, computes volume and hands over for review", async () => {
    const { quoteId } = await createQuoteRequest(
      db,
      { userId: ids.userA, companyId: ids.companyA },
      { customerName: "Morgan Lee", customerPhone: "+61412333444", customerEmail: null },
    );
    await flow.saveMove(db, quoteId, {
      origin: { address: "12 Church St, Parramatta NSW 2150" },
      destination: { address: "7 Beach Rd, Bondi Beach NSW 2026" },
      moveDate: null,
    });
    const living = (await flow.addRoom(db, quoteId, "Living room"))!;
    const garage = (await flow.addRoom(db, quoteId, "Garage"))!;
    await addPhoto(quoteId, living, "room-1.jpg");
    await addPhoto(quoteId, living, "duplicate-of-1.jpg");
    await addPhoto(quoteId, living, "blurry.jpg");
    await addPhoto(quoteId, garage, "room-4.jpg");
    await addPhoto(quoteId, garage, "blurry-unique.jpg");
    await flow.saveBoxes(db, quoteId, 25);
    await flow.saveSpecials(db, quoteId, [{ type: "piano_upright", notes: "" }]);
    await db.asSystem((tx) =>
      tx.query(
        `insert into public.audio_notes (quote_id, company_id, storage_path, content_type, bytes, duration_seconds)
         select id, company_id, 'quotes/a/note.webm', 'audio/webm', 1000, 12 from public.quotes where id = $1`,
        [quoteId],
      ),
    );
    files.set("quotes/a/note.webm", Buffer.from("fake-audio"));
    expect((await flow.submitQuote(db, quoteId, true)).ok).toBe(true);

    const transcription = {
      kind: "mock" as const,
      transcribe: async () => "Just so you know, the sofa in the living room stays with the house.",
    };
    const estimate = (id: string, a: QuoteAnalysis) =>
      buildEstimate({ db, routes: { kind: "mock", drive: async (o, d) => mockRoute(o, d) } }, id, a);
    const analysis = await analyseQuote(
      { db, storage: store, provider: mockProvider(), transcription, estimate },
      quoteId,
    );

    // Photo quality: of the 3 near-identical living-room shots only the sharpest is analysed; the blurry shot of
    // another scene is flagged as blurry.
    const statuses = await db.asSystem((tx) =>
      tx.query<{ storage_path: string; status: string; room_id: string }>(
        "select storage_path, status, room_id from public.photos where quote_id = $1",
        [quoteId],
      ),
    );
    const status = (fixture: string) => statuses.find((s) => s.storage_path.includes(`/${fixture}-`))?.status;
    const livingShots = ["room-1.jpg", "duplicate-of-1.jpg", "blurry.jpg"].map(status);
    expect(livingShots.filter((s) => s === "ok")).toHaveLength(1);
    expect(status("blurry.jpg")).not.toBe("ok");
    expect(status("blurry-unique.jpg")).toBe("blurry");
    expect(status("room-4.jpg")).toBe("ok");
    expect(analysis.warnings.map((w) => w.code)).toEqual(
      expect.arrayContaining(["blurry_photo", "duplicate_photo"]),
    );

    // Voice note: the sofa is now staying, and excluded from the volume
    const [sofa] = await db.asSystem((tx) =>
      tx.query<{ staying: boolean; notes: string }>(
        "select staying, notes from public.items where quote_id = $1 and volume_key = 'sofa_3_seater'",
        [quoteId],
      ),
    );
    expect(sofa?.staying).toBe(true);
    expect(sofa?.notes).toMatch(/Voice note/);
    expect(analysis.audio?.transcript).toMatch(/sofa/);
    expect(analysis.audio?.applied.length).toBe(1);

    // Volume: from the table, as a range, includes boxes (max of detected vs 25) and the declared piano
    expect(analysis.volume.minM3).toBeLessThan(analysis.volume.expectedM3);
    expect(analysis.volume.maxM3).toBeGreaterThan(analysis.volume.expectedM3);
    expect(analysis.volume.boxesUsed).toBe(25);
    expect(analysis.volume.byRoom.map((r) => r.roomName)).toEqual(
      expect.arrayContaining(["Living room", "Garage", "Boxes", "Special items"]),
    );
    expect(analysis.ai.calls).toBeGreaterThanOrEqual(4); // detect + verify per room

    const [q] = await db.asSystem((tx) =>
      tx.query<{ status: string; analysis: unknown }>(
        "select status, analysis from public.quotes where id = $1",
        [quoteId],
      ),
    );
    expect(q?.status).toBe("pending_review");
    expect(q?.analysis).toMatchObject({ volume: { expectedM3: analysis.volume.expectedM3 } });

    // Estimate: route, crew (piano → 3 men), hours and price from the company's rates
    const [e] = await db.asSystem((tx) =>
      tx.query<{ estimate: StoredEstimate }>("select estimate from public.quotes where id = $1", [quoteId]),
    );
    expect(e?.estimate.route.source).toBe("mock");
    expect(e?.estimate.men).toBe(3);
    expect(e?.estimate.hours.total).toBeGreaterThan(0);
    expect(e?.estimate.priceCents).toBe(Math.round(e!.estimate.hours.total * (15000 + 5500) + 15000));

    // Re-running never applies the voice note twice
    const again = await analyseQuote(
      { db, storage: store, provider: mockProvider(), transcription },
      quoteId,
    );
    expect(again.volume.expectedM3).toBe(analysis.volume.expectedM3);
  });

  it("a provider outage marks the rooms failed, warns, and still reaches review", async () => {
    const { quoteId } = await createQuoteRequest(
      db,
      { userId: ids.userA, companyId: ids.companyA },
      { customerName: "Ash", customerPhone: "+61412555666", customerEmail: null },
    );
    const room = (await flow.addRoom(db, quoteId, "Kitchen"))!;
    await addPhoto(quoteId, room, "room-5.jpg");
    await db.asSystem((tx) =>
      tx.query("update public.quotes set status = 'analysing' where id = $1", [quoteId]),
    );
    const analysis = await analyseQuote(
      {
        db,
        storage: store,
        provider: mockProvider({ transientFailures: 1000 }),
        transcription: { kind: "mock", transcribe: async () => "" },
        runOptions: { providerAttempts: 2, baseDelayMs: 1, sleep: async () => undefined },
      },
      quoteId,
    );
    expect(analysis.warnings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: "detection_failed", room: "Kitchen" })]),
    );
    const [q] = await db.asSystem((tx) =>
      tx.query<{ status: string }>("select status from public.quotes where id = $1", [quoteId]),
    );
    expect(q?.status).toBe("pending_review");
  });
});
