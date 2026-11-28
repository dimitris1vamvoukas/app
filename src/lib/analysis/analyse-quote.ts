import { runRoomDetection, type RoomDetectionDeps } from "./room-detection";

/**
 * Full analysis after submission. Phase 3: make sure every room has an up-to-date detection, then hand the quote
 * to the company for review. (Phase 4 adds audio adjustments and the volume range; Phase 5 the estimate.)
 */
export async function analyseQuote(deps: RoomDetectionDeps, quoteId: string): Promise<void> {
  const rooms = await deps.db.asSystem((tx) =>
    tx.query<{
      id: string;
      detection_status: string;
      photos_version: number;
      detected_version: number | null;
    }>(
      "select id, detection_status, photos_version, detected_version from public.rooms where quote_id = $1",
      [quoteId],
    ),
  );
  for (const r of rooms) {
    if (r.detection_status !== "done" || r.detected_version !== r.photos_version) {
      await runRoomDetection(deps, quoteId, r.id).catch(() => undefined);
    }
  }
  await deps.db.asSystem((tx) =>
    tx.query(
      "update public.quotes set status = 'pending_review', updated_at = now() where id = $1 and status = 'analysing'",
      [quoteId],
    ),
  );
}
