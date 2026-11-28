import type { Database } from "@/lib/db/database";
import type { StorageProvider } from "@/lib/storage";
import { BLUR_THRESHOLD, classifyPhotos } from "@/lib/images/quality";
import { detectRoom, type RunOptions } from "@/lib/ai/detect";
import type { CatalogEntry, VisionProvider } from "@/lib/ai/types";

export interface RoomDetectionDeps {
  db: Database;
  storage: Pick<StorageProvider, "get">;
  provider: VisionProvider;
  runOptions?: RunOptions;
}

/** Max photos sent to the model per room (the sharpest, de-duplicated ones). */
export const MAX_PHOTOS_PER_CALL = 12;

/**
 * Background job for one room: quality filter (blurry/duplicate) → detection + verification → replace the
 * room's AI items. Customer-edited items are never overwritten. If photos changed while the job ran, its result
 * is discarded (a newer job will run).
 */
export async function runRoomDetection(
  deps: RoomDetectionDeps,
  quoteId: string,
  roomId: string,
): Promise<void> {
  const { db } = deps;
  const [room] = await db.asSystem((tx) =>
    tx.query<{ id: string; name: string; company_id: string; photos_version: number }>(
      `update public.rooms set detection_status = 'running', detection_error = null
        where id = $1 and quote_id = $2 returning id, name, company_id, photos_version`,
      [roomId, quoteId],
    ),
  );
  if (!room) return;

  try {
    const photos = await db.asSystem((tx) =>
      tx.query<{ id: string; storage_path: string; blur_score: number | null; phash: string | null }>(
        `select id, storage_path, blur_score, phash from public.photos
          where room_id = $1 and status <> 'deleted' order by uploaded_at`,
        [roomId],
      ),
    );
    const verdicts = classifyPhotos(
      photos.map((p) => ({ id: p.id, blurScore: p.blur_score ?? 0, phash: p.phash ?? "0".repeat(16) })),
    );
    await db.asSystem(async (tx) => {
      for (const v of verdicts) {
        await tx.query("update public.photos set status = $2 where id = $1", [v.id, v.status]);
      }
    });
    const usable = photos
      .filter((p) => verdicts.find((v) => v.id === p.id)?.status === "ok")
      .sort((a, b) => (b.blur_score ?? 0) - (a.blur_score ?? 0))
      .slice(0, MAX_PHOTOS_PER_CALL);

    const images = [];
    for (const p of usable) {
      const jpeg = await deps.storage.get(p.storage_path);
      if (jpeg) images.push({ id: p.id, jpeg });
    }
    const catalog = await db.asSystem((tx) =>
      tx.query<CatalogEntry>(
        "select key, label from public.volume_table where company_id = $1 order by key",
        [room.company_id],
      ),
    );

    const result = await detectRoom(deps.provider, { roomName: room.name, images, catalog }, deps.runOptions);
    const qualityWarnings = [
      ...verdicts.filter((v) => v.status === "blurry").map((v) => `blurry_photo:${v.id}`),
      ...verdicts.filter((v) => v.status === "duplicate").map((v) => `duplicate_photo:${v.id}`),
    ];
    const allBlurry = photos.length > 0 && photos.every((p) => (p.blur_score ?? 0) < BLUR_THRESHOLD);
    if (allBlurry) qualityWarnings.push("all_photos_blurry");

    await db.asSystem(async (tx) => {
      const [current] = await tx.query<{ photos_version: number }>(
        "select photos_version from public.rooms where id = $1 for update",
        [roomId],
      );
      if (!current || current.photos_version !== room.photos_version) return; // stale: newer photos arrived
      const locked = await tx.query<{ volume_key: string | null }>(
        "select volume_key from public.items where room_id = $1 and (customer_edited or source <> 'ai')",
        [roomId],
      );
      const lockedKeys = new Set(locked.map((l) => l.volume_key).filter(Boolean));
      await tx.query(
        "delete from public.items where room_id = $1 and source = 'ai' and not customer_edited",
        [roomId],
      );
      for (const it of result.items) {
        if (lockedKeys.has(it.key)) continue;
        await tx.query(
          `insert into public.items (room_id, quote_id, company_id, volume_key, label, quantity, ai_quantity, confidence,
             source, photo_ids, notes)
           values ($1, $2, $3, $4, $5, $6, $6, $7, 'ai', $8::uuid[], $9)`,
          [
            roomId,
            quoteId,
            room.company_id,
            it.key,
            it.label.slice(0, 80),
            it.quantity,
            it.confidence,
            it.photoIds,
            it.notes || null,
          ],
        );
      }
      await tx.query(
        `update public.rooms set detection_status = 'done', detected_at = now(), detected_version = $2,
           detection_meta = $3::jsonb where id = $1`,
        [
          roomId,
          room.photos_version,
          JSON.stringify({
            provider: deps.provider.name,
            model: deps.provider.model,
            warnings: [...qualityWarnings, ...result.warnings],
            verificationChanges: result.verificationChanges,
            photosAnalysed: images.length,
            costUsd: result.calls.reduce((s, c) => s + c.costUsd, 0),
            latencyMs: result.calls.reduce((s, c) => s + c.latencyMs, 0),
            calls: result.calls.length,
          }),
        ],
      );
    });
  } catch (err) {
    const message = err instanceof Error ? err.message.slice(0, 300) : "unknown error";
    await db.asSystem((tx) =>
      tx.query("update public.rooms set detection_status = 'failed', detection_error = $2 where id = $1", [
        roomId,
        message,
      ]),
    );
    throw err;
  }
}
