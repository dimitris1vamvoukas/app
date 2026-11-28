import type { Queryable } from "@/lib/db/types";
import { runTask } from "@/lib/ai/detect";
import { audioAdjustmentSchema } from "@/lib/ai/schema";
import { planAudioAdjustments, type AdjustmentOp } from "@/lib/ai/audio-adjust";
import type { CatalogEntry } from "@/lib/ai/types";
import type { TranscriptionProvider } from "@/lib/services/transcription";
import { computeVolume, LOW_CONFIDENCE, type VolumeEntry } from "@/lib/volume/calc";
import { runRoomDetection, type RoomDetectionDeps } from "./room-detection";

export interface AnalysisDeps extends RoomDetectionDeps {
  transcription: TranscriptionProvider;
  /** Called once the quote is ready for review (Phase 6: notify the company). */
  onReady?: (quoteId: string) => Promise<void>;
  /** Computes the time/price estimate (route lookup happens here, outside any DB transaction). */
  estimate?: (quoteId: string, analysis: QuoteAnalysis) => Promise<unknown | null>;
}

export interface AnalysisWarning {
  code: string;
  room?: string;
  detail?: string;
}

export interface QuoteAnalysis {
  volume: {
    expectedM3: number;
    minM3: number;
    maxM3: number;
    extraMinutes: number;
    boxesUsed: number;
    byRoom: { roomName: string; expectedM3: number }[];
  };
  warnings: AnalysisWarning[];
  audio: { transcript: string; applied: string[]; unmatched: string[]; notes: string[] } | null;
  ai: { provider: string; model: string; costUsd: number; latencyMs: number; calls: number };
  analysedAt: string;
}

interface RoomRow {
  id: string;
  name: string;
  detection_status: string;
  photos_version: number;
  detected_version: number | null;
  detection_error: string | null;
  detection_meta: {
    warnings?: string[];
    costUsd?: number;
    latencyMs?: number;
    calls?: number;
    provider?: string;
    model?: string;
  } | null;
}

/**
 * Full analysis after the customer submits:
 *  1. every room has an up-to-date detection (quality filter → detect → verify), retried once if it failed;
 *  2. the voice note is transcribed and its explicit instructions adjust the list ("the sofa stays");
 *  3. the volume range is computed from the company's volume table (the AI never computes m³);
 *  4. warnings are collected for the reviewer; the quote moves to pending_review.
 */
export async function analyseQuote(deps: AnalysisDeps, quoteId: string): Promise<QuoteAnalysis> {
  const { db } = deps;
  const warnings: AnalysisWarning[] = [];

  // 1. Detection
  const roomsBefore = await loadRooms(db.asSystem.bind(db), quoteId);
  for (const r of roomsBefore) {
    if (r.detection_status !== "done" || r.detected_version !== r.photos_version) {
      await runRoomDetection(deps, quoteId, r.id).catch(() => undefined);
    }
  }
  const rooms = await loadRooms(db.asSystem.bind(db), quoteId);

  const [quote] = await db.asSystem((tx) =>
    tx.query<{ company_id: string; boxes_estimate: number | null; special_items: { type: string }[] }>(
      "select company_id, boxes_estimate, special_items from public.quotes where id = $1",
      [quoteId],
    ),
  );
  if (!quote) throw new Error("quote not found");
  const table = await db.asSystem((tx) =>
    tx.query<{ key: string; label: string; volume_m3: number; variance: number; extra_minutes: number }>(
      `select key, label, volume_m3::float8 as volume_m3, variance::float8 as variance, extra_minutes
         from public.volume_table where company_id = $1`,
      [quote.company_id],
    ),
  );
  const volumeTable: VolumeEntry[] = table.map((r) => ({
    key: r.key,
    label: r.label,
    volumeM3: Number(r.volume_m3),
    variance: Number(r.variance),
    extraMinutes: r.extra_minutes,
  }));
  const catalog: CatalogEntry[] = volumeTable.map((v) => ({ key: v.key, label: v.label }));

  // 2. Voice note
  let audio: QuoteAnalysis["audio"] = null;
  let audioCost = 0;
  const [note] = await db.asSystem((tx) =>
    tx.query<{
      id: string;
      storage_path: string;
      content_type: string;
      transcript: string | null;
      processed_at: Date | null;
    }>(
      "select id, storage_path, content_type, transcript, processed_at from public.audio_notes where quote_id = $1 limit 1",
      [quoteId],
    ),
  );
  if (note) {
    let transcript = note.transcript;
    if (!transcript) {
      try {
        const bytes = await deps.storage.get(note.storage_path);
        if (!bytes) throw new Error("audio file missing");
        transcript = (await deps.transcription.transcribe(bytes, note.content_type)).trim();
        await db.asSystem((tx) =>
          tx.query(
            "update public.audio_notes set transcript = $2, transcription_error = null where id = $1",
            [note.id, transcript],
          ),
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message.slice(0, 200) : "unknown";
        warnings.push({ code: "transcription_failed", detail: msg });
        await db.asSystem((tx) =>
          tx.query("update public.audio_notes set transcription_error = $2 where id = $1", [note.id, msg]),
        );
      }
    }
    if (transcript) {
      audio = { transcript, applied: [], unmatched: [], notes: [] };
      if (!note.processed_at) {
        try {
          const items = await loadItems(db.asSystem.bind(db), quoteId);
          const res = await runTask(
            deps.provider,
            {
              kind: "audio",
              transcript,
              catalog,
              rooms: rooms.map((r) => ({
                name: r.name,
                items: items
                  .filter((i) => i.roomId === r.id)
                  .map((i) => ({ key: i.key, label: i.label, quantity: i.quantity })),
              })),
            },
            audioAdjustmentSchema,
            deps.runOptions,
          );
          audioCost = res.calls.reduce((s, c) => s + c.costUsd, 0);
          const ops = planAudioAdjustments(
            items.map((i) => ({
              id: i.id,
              roomName: i.roomName,
              key: i.key,
              label: i.label,
              quantity: i.quantity,
              staying: i.staying,
            })),
            res.data,
            rooms.map((r) => r.name),
          );
          await db.asSystem(async (tx) => {
            await applyOps(tx, quoteId, quote.company_id, rooms, catalog, ops, audio!);
            await tx.query("update public.audio_notes set processed_at = now() where id = $1", [note.id]);
          });
        } catch (err) {
          warnings.push({
            code: "audio_adjustments_failed",
            detail: err instanceof Error ? err.message.slice(0, 200) : "unknown",
          });
        }
      } else {
        audio.applied.push("(already applied in a previous analysis)");
      }
    }
  }

  // 3. Volume
  const items = await loadItems(db.asSystem.bind(db), quoteId);
  const volume = computeVolume({
    items: items.map((i) => ({
      roomName: i.roomName,
      key: i.key,
      label: i.label,
      quantity: i.quantity,
      confidence: i.source === "ai" && !i.customerEdited ? i.confidence : null,
      staying: i.staying,
    })),
    table: volumeTable,
    boxesEstimate: quote.boxes_estimate,
    specials: (quote.special_items ?? []) as { type: "piano_upright" }[],
  });

  // 4. Warnings for the reviewer
  for (const r of rooms) {
    if (r.detection_status === "failed")
      warnings.push({ code: "detection_failed", room: r.name, detail: r.detection_error ?? undefined });
    for (const w of r.detection_meta?.warnings ?? []) {
      const sep = w.indexOf(":");
      const code = sep === -1 ? w : w.slice(0, sep);
      const detail = sep === -1 ? undefined : w.slice(sep + 1).trim();
      warnings.push({ code: code.trim(), room: r.name, detail });
    }
    const roomItems = items.filter((i) => i.roomId === r.id && !i.staying);
    if (r.detection_status === "done" && roomItems.length === 0)
      warnings.push({ code: "no_items_detected", room: r.name });
  }
  const low = items.filter(
    (i) => i.source === "ai" && !i.customerEdited && i.confidence !== null && i.confidence < LOW_CONFIDENCE,
  );
  for (const i of low) warnings.push({ code: "low_confidence", room: i.roomName, detail: i.label });
  for (const k of volume.unknownKeys) warnings.push({ code: "unknown_volume_key", detail: k });
  const edited = items.filter((i) => i.customerEdited).length;
  if (edited) warnings.push({ code: "customer_edits", detail: String(edited) });

  const ai = rooms.reduce(
    (acc, r) => ({
      provider: r.detection_meta?.provider ?? acc.provider,
      model: r.detection_meta?.model ?? acc.model,
      costUsd: acc.costUsd + (r.detection_meta?.costUsd ?? 0),
      latencyMs: acc.latencyMs + (r.detection_meta?.latencyMs ?? 0),
      calls: acc.calls + (r.detection_meta?.calls ?? 0),
    }),
    {
      provider: deps.provider.name as string,
      model: deps.provider.model,
      costUsd: audioCost,
      latencyMs: 0,
      calls: 0,
    },
  );

  const analysis: QuoteAnalysis = {
    volume: {
      expectedM3: volume.expectedM3,
      minM3: volume.minM3,
      maxM3: volume.maxM3,
      extraMinutes: volume.extraMinutes,
      boxesUsed: volume.boxesUsed,
      byRoom: volume.byRoom,
    },
    warnings,
    audio,
    ai,
    analysedAt: new Date().toISOString(),
  };

  let estimate: unknown = null;
  if (deps.estimate) {
    try {
      estimate = await deps.estimate(quoteId, analysis);
    } catch (err) {
      analysis.warnings.push({
        code: "estimate_failed",
        detail: err instanceof Error ? err.message.slice(0, 200) : "unknown",
      });
    }
  }

  await db.asSystem(async (tx) => {
    await tx.query(
      `update public.quotes set analysis = $2::jsonb, estimate = coalesce($3::jsonb, estimate), analysed_at = now(),
         updated_at = now() where id = $1`,
      [quoteId, JSON.stringify(analysis), estimate ? JSON.stringify(estimate) : null],
    );
    await tx.query(
      "update public.quotes set status = 'pending_review' where id = $1 and status = 'analysing'",
      [quoteId],
    );
  });
  if (deps.onReady) await deps.onReady(quoteId).catch(() => undefined);
  return analysis;
}

type SystemRunner = <T>(fn: (tx: Queryable) => Promise<T>) => Promise<T>;

async function loadRooms(run: SystemRunner, quoteId: string): Promise<RoomRow[]> {
  return run((tx) =>
    tx.query<RoomRow>(
      `select id, name, detection_status, photos_version, detected_version, detection_error, detection_meta
         from public.rooms where quote_id = $1 order by position, created_at`,
      [quoteId],
    ),
  );
}

interface ItemRow {
  id: string;
  roomId: string;
  roomName: string;
  key: string | null;
  label: string;
  quantity: number;
  confidence: number | null;
  source: string;
  staying: boolean;
  customerEdited: boolean;
}

async function loadItems(run: SystemRunner, quoteId: string): Promise<ItemRow[]> {
  const rows = await run((tx) =>
    tx.query<{
      id: string;
      room_id: string;
      room_name: string;
      volume_key: string | null;
      label: string;
      quantity: number;
      confidence: string | number | null;
      source: string;
      staying: boolean;
      customer_edited: boolean;
    }>(
      `select i.id, i.room_id, r.name as room_name, i.volume_key, i.label, i.quantity, i.confidence, i.source, i.staying,
              i.customer_edited
         from public.items i join public.rooms r on r.id = i.room_id
        where i.quote_id = $1 order by r.position, i.created_at`,
      [quoteId],
    ),
  );
  return rows.map((r) => ({
    id: r.id,
    roomId: r.room_id,
    roomName: r.room_name,
    key: r.volume_key,
    label: r.label,
    quantity: r.quantity,
    confidence: r.confidence === null ? null : Number(r.confidence),
    source: r.source,
    staying: r.staying,
    customerEdited: r.customer_edited,
  }));
}

async function applyOps(
  tx: Queryable,
  quoteId: string,
  companyId: string,
  rooms: RoomRow[],
  catalog: CatalogEntry[],
  ops: AdjustmentOp[],
  audio: NonNullable<QuoteAnalysis["audio"]>,
) {
  const known = new Set(catalog.map((c) => c.key));
  for (const op of ops) {
    switch (op.op) {
      case "set_staying":
        await tx.query(
          "update public.items set staying = true, notes = left(coalesce(notes || ' ', '') || $3, 200) where id = $1 and quote_id = $2",
          [op.itemId, quoteId, `Voice note: "${op.quote}"`],
        );
        audio.applied.push(`Marked as staying: "${op.quote}"`);
        break;
      case "set_quantity":
        await tx.query("update public.items set quantity = $3 where id = $1 and quote_id = $2", [
          op.itemId,
          quoteId,
          op.quantity,
        ]);
        audio.applied.push(`Quantity set to ${op.quantity}: "${op.quote}"`);
        break;
      case "add": {
        const room = rooms.find((r) => r.name === op.roomName) ?? rooms[0];
        if (!room) {
          audio.unmatched.push(`add ${op.label}: no room`);
          break;
        }
        await tx.query(
          `insert into public.items (room_id, quote_id, company_id, volume_key, label, quantity, source, notes)
           values ($1, $2, $3, $4, $5, $6, 'audio', $7)`,
          [
            room.id,
            quoteId,
            companyId,
            op.key && known.has(op.key) ? op.key : "other_medium",
            op.label.slice(0, 80),
            op.quantity,
            `Voice note: "${op.quote}"`.slice(0, 200),
          ],
        );
        audio.applied.push(`Added ${op.quantity} × ${op.label} to ${room.name}: "${op.quote}"`);
        break;
      }
      case "note":
        audio.notes.push(op.text);
        break;
      case "unmatched":
        audio.unmatched.push(`${op.description} ("${op.quote}")`);
        break;
    }
  }
}
