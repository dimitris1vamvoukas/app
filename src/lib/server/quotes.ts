import type { Database } from "@/lib/db/database";
import type { Queryable } from "@/lib/db/types";
import type { StorageProvider } from "@/lib/storage";
import type { QuoteAnalysis } from "@/lib/analysis/analyse-quote";
import type { StoredEstimate } from "@/lib/analysis/estimate";
import type { Access, Place, SpecialItem } from "@/lib/validation/customer";
import { computeVolume, type VolumeEntry } from "@/lib/volume/calc";
import { z } from "zod";

export const QUOTE_STATUSES = [
  "awaiting_customer",
  "analysing",
  "pending_review",
  "approved",
  "sent",
  "accepted",
  "rejected",
  "expired",
] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

export interface MemberRef {
  userId: string;
  companyId: string;
}

export const listFilterSchema = z.object({
  status: z.enum(QUOTE_STATUSES).optional().catch(undefined),
  q: z.string().trim().max(100).optional().catch(undefined),
});

export interface QuoteListRow {
  id: string;
  reference: string;
  customerName: string;
  customerPhone: string;
  status: QuoteStatus;
  createdAt: Date;
  submittedAt: Date | null;
  moveDate: string | null;
  origin: string | null;
  destination: string | null;
  priceCents: number | null;
  volumeM3: number | null;
}

/** Company quote list under RLS (asUser) plus an explicit company_id filter (defence in depth). */
export async function listQuotes(
  database: Database,
  m: MemberRef,
  filter: z.infer<typeof listFilterSchema>,
): Promise<QuoteListRow[]> {
  const params: unknown[] = [m.companyId];
  const where = ["q.company_id = $1"];
  if (filter.status) {
    params.push(filter.status);
    where.push(`q.status = $${params.length}`);
  }
  if (filter.q) {
    params.push(`%${filter.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`);
    const p = `$${params.length}`;
    where.push(
      `(q.customer_name ilike ${p} or q.reference ilike ${p} or q.customer_phone ilike ${p} or coalesce(q.customer_email, '') ilike ${p}
        or coalesce(q.origin->>'address', '') ilike ${p} or coalesce(q.destination->>'address', '') ilike ${p})`,
    );
  }
  const rows = await database.asUser(m.userId, (tx) =>
    tx.query<{
      id: string;
      reference: string;
      customer_name: string;
      customer_phone: string;
      status: QuoteStatus;
      created_at: Date;
      submitted_at: Date | null;
      move_date: Date | string | null;
      origin: Place | null;
      destination: Place | null;
      final: { priceCents?: number } | null;
      estimate: { priceCents?: number } | null;
      analysis: { volume?: { expectedM3?: number } } | null;
    }>(
      `select q.id, q.reference, q.customer_name, q.customer_phone, q.status, q.created_at, q.submitted_at, q.move_date,
              q.origin, q.destination, q.final, q.estimate, q.analysis
         from public.quotes q where ${where.join(" and ")}
        order by coalesce(q.submitted_at, q.created_at) desc limit 200`,
      params,
    ),
  );
  return rows.map((r) => ({
    id: r.id,
    reference: r.reference,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    status: r.status,
    createdAt: r.created_at,
    submittedAt: r.submitted_at,
    moveDate: toIsoDate(r.move_date),
    origin: r.origin?.address ?? null,
    destination: r.destination?.address ?? null,
    priceCents: r.final?.priceCents ?? r.estimate?.priceCents ?? null,
    volumeM3: r.analysis?.volume?.expectedM3 ?? null,
  }));
}

export function toIsoDate(v: Date | string | null | undefined): string | null {
  if (!v) return null;
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
}

export const finalSchema = z.object({
  hours: z.coerce.number().min(0.25).max(100),
  men: z.coerce.number().int().min(1).max(20),
  truck: z.string().trim().min(1).max(60),
  priceCents: z.coerce.number().int().min(0).max(100_000_00),
  notes: z.string().trim().max(1000).default(""),
});
export type FinalQuote = z.infer<typeof finalSchema>;

export interface QuoteDetail {
  id: string;
  reference: string;
  status: QuoteStatus;
  customerName: string;
  customerPhone: string;
  customerEmail: string | null;
  createdAt: Date;
  submittedAt: Date | null;
  approvedAt: Date | null;
  sentAt: Date | null;
  respondedAt: Date | null;
  responseNote: string | null;
  moveDate: string | null;
  origin: Place | null;
  destination: Place | null;
  originAccess: Access | null;
  destinationAccess: Access | null;
  specials: SpecialItem[];
  boxes: number | null;
  analysis: QuoteAnalysis | null;
  estimate: StoredEstimate | null;
  final: FinalQuote | null;
  pdfPath: string | null;
  rooms: {
    id: string;
    name: string;
    detectionStatus: string;
    verificationChanges: string[];
    photos: {
      id: string;
      url: string;
      status: string;
      uploadedAt: Date;
      width: number | null;
      height: number | null;
    }[];
    items: {
      id: string;
      label: string;
      volumeKey: string | null;
      quantity: number;
      aiQuantity: number | null;
      confidence: number | null;
      source: string;
      staying: boolean;
      customerEdited: boolean;
      notes: string | null;
    }[];
  }[];
  audio: { url: string; durationSeconds: number | null; transcript: string | null } | null;
}

export async function getQuoteDetail(
  database: Database,
  store: Pick<StorageProvider, "signedUrl">,
  m: MemberRef,
  quoteId: string,
): Promise<QuoteDetail | null> {
  if (!z.uuid().safeParse(quoteId).success) return null;
  const data = await database.asUser(m.userId, async (tx) => {
    const [q] = await tx.query<Record<string, unknown>>(
      "select * from public.quotes where id = $1 and company_id = $2",
      [quoteId, m.companyId],
    );
    if (!q) return null;
    const rooms = await tx.query<{
      id: string;
      name: string;
      detection_status: string;
      detection_meta: { verificationChanges?: string[] } | null;
    }>(
      "select id, name, detection_status, detection_meta from public.rooms where quote_id = $1 order by position, created_at",
      [quoteId],
    );
    const photos = await tx.query<{
      id: string;
      room_id: string;
      storage_path: string;
      status: string;
      uploaded_at: Date;
      width: number | null;
      height: number | null;
    }>(
      "select id, room_id, storage_path, status, uploaded_at, width, height from public.photos where quote_id = $1 and status <> 'deleted' order by uploaded_at",
      [quoteId],
    );
    const items = await tx.query<{
      id: string;
      room_id: string;
      label: string;
      volume_key: string | null;
      quantity: number;
      ai_quantity: number | null;
      confidence: string | number | null;
      source: string;
      staying: boolean;
      customer_edited: boolean;
      notes: string | null;
    }>(
      `select id, room_id, label, volume_key, quantity, ai_quantity, confidence, source, staying, customer_edited, notes
         from public.items where quote_id = $1 order by created_at, label`,
      [quoteId],
    );
    const [audio] = await tx.query<{
      storage_path: string;
      duration_seconds: string | number | null;
      transcript: string | null;
    }>(
      "select storage_path, duration_seconds, transcript from public.audio_notes where quote_id = $1 limit 1",
      [quoteId],
    );
    return { q, rooms, photos, items, audio };
  });
  if (!data) return null;
  const { q } = data;
  const urls = new Map<string, string>();
  for (const p of data.photos) urls.set(p.id, await store.signedUrl(p.storage_path, 3600));
  return {
    id: q.id as string,
    reference: q.reference as string,
    status: q.status as QuoteStatus,
    customerName: q.customer_name as string,
    customerPhone: q.customer_phone as string,
    customerEmail: (q.customer_email as string | null) ?? null,
    createdAt: q.created_at as Date,
    submittedAt: (q.submitted_at as Date | null) ?? null,
    approvedAt: (q.approved_at as Date | null) ?? null,
    sentAt: (q.sent_at as Date | null) ?? null,
    respondedAt: (q.responded_at as Date | null) ?? null,
    responseNote: (q.response_note as string | null) ?? null,
    moveDate: toIsoDate(q.move_date as Date | string | null),
    origin: (q.origin as Place | null) ?? null,
    destination: (q.destination as Place | null) ?? null,
    originAccess: (q.origin_access as Access | null) ?? null,
    destinationAccess: (q.destination_access as Access | null) ?? null,
    specials: (q.special_items as SpecialItem[] | null) ?? [],
    boxes: (q.boxes_estimate as number | null) ?? null,
    analysis: (q.analysis as QuoteAnalysis | null) ?? null,
    estimate: (q.estimate as StoredEstimate | null) ?? null,
    final: (q.final as FinalQuote | null) ?? null,
    pdfPath: (q.pdf_path as string | null) ?? null,
    rooms: data.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      detectionStatus: r.detection_status,
      verificationChanges: r.detection_meta?.verificationChanges ?? [],
      photos: data.photos
        .filter((p) => p.room_id === r.id)
        .map((p) => ({
          id: p.id,
          url: urls.get(p.id)!,
          status: p.status,
          uploadedAt: p.uploaded_at,
          width: p.width,
          height: p.height,
        })),
      items: data.items
        .filter((i) => i.room_id === r.id)
        .map((i) => ({
          id: i.id,
          label: i.label,
          volumeKey: i.volume_key,
          quantity: i.quantity,
          aiQuantity: i.ai_quantity,
          confidence: i.confidence === null ? null : Number(i.confidence),
          source: i.source,
          staying: i.staying,
          customerEdited: i.customer_edited,
          notes: i.notes,
        })),
    })),
    audio: data.audio
      ? {
          url: await store.signedUrl(data.audio.storage_path, 3600),
          durationSeconds: data.audio.duration_seconds === null ? null : Number(data.audio.duration_seconds),
          transcript: data.audio.transcript,
        }
      : null,
  };
}

/** Statuses in which the company may still edit the inventory and the final figures. */
export const EDITABLE: QuoteStatus[] = ["pending_review", "approved"];

async function assertEditable(tx: Queryable, m: MemberRef, quoteId: string) {
  const [q] = await tx.query<{ status: QuoteStatus }>(
    "select status from public.quotes where id = $1 and company_id = $2 for update",
    [quoteId, m.companyId],
  );
  if (!q) throw new QuoteError("not_found");
  if (!EDITABLE.includes(q.status)) throw new QuoteError("not_editable");
  return q;
}

export class QuoteError extends Error {
  constructor(readonly code: "not_found" | "not_editable" | "invalid" | "not_approved") {
    super(code);
  }
}

export async function companyUpdateItem(
  database: Database,
  m: MemberRef,
  quoteId: string,
  v: { itemId: string; quantity?: number; staying?: boolean },
) {
  await database.asUser(m.userId, async (tx) => {
    await assertEditable(tx, m, quoteId);
    await tx.query(
      "update public.items set quantity = coalesce($3, quantity), staying = coalesce($4, staying) where id = $1 and quote_id = $2",
      [v.itemId, quoteId, v.quantity ?? null, v.staying ?? null],
    );
  });
}

export async function companyAddItem(
  database: Database,
  m: MemberRef,
  quoteId: string,
  v: { roomId: string; label: string; volumeKey: string | null; quantity: number },
) {
  await database.asUser(m.userId, async (tx) => {
    await assertEditable(tx, m, quoteId);
    await tx.query(
      `insert into public.items (room_id, quote_id, company_id, volume_key, label, quantity, source)
       values ($1, $2, $3, $4, $5, $6, 'company')`,
      [v.roomId, quoteId, m.companyId, v.volumeKey, v.label, v.quantity],
    );
  });
}

export async function companyDeleteItem(database: Database, m: MemberRef, quoteId: string, itemId: string) {
  await database.asUser(m.userId, async (tx) => {
    await assertEditable(tx, m, quoteId);
    await tx.query("delete from public.items where id = $1 and quote_id = $2", [itemId, quoteId]);
  });
}

/** Recomputes the volume from the current inventory (after company edits) without calling the AI again. */
export async function recomputeVolume(tx: Queryable, quoteId: string, companyId: string) {
  const [q] = await tx.query<{
    analysis: QuoteAnalysis | null;
    boxes_estimate: number | null;
    special_items: SpecialItem[];
  }>("select analysis, boxes_estimate, special_items from public.quotes where id = $1 and company_id = $2", [
    quoteId,
    companyId,
  ]);
  if (!q?.analysis) return null;
  const table = await tx.query<{
    key: string;
    label: string;
    volume_m3: number;
    variance: number;
    extra_minutes: number;
  }>(
    "select key, label, volume_m3::float8 as volume_m3, variance::float8 as variance, extra_minutes from public.volume_table where company_id = $1",
    [companyId],
  );
  const items = await tx.query<{
    room_name: string;
    volume_key: string | null;
    label: string;
    quantity: number;
    confidence: string | number | null;
    staying: boolean;
    source: string;
    customer_edited: boolean;
  }>(
    `select r.name as room_name, i.volume_key, i.label, i.quantity, i.confidence, i.staying, i.source, i.customer_edited
       from public.items i join public.rooms r on r.id = i.room_id where i.quote_id = $1`,
    [quoteId],
  );
  const volumeTable: VolumeEntry[] = table.map((t) => ({
    key: t.key,
    label: t.label,
    volumeM3: Number(t.volume_m3),
    variance: Number(t.variance),
    extraMinutes: t.extra_minutes,
  }));
  const v = computeVolume({
    items: items.map((i) => ({
      roomName: i.room_name,
      key: i.volume_key,
      label: i.label,
      quantity: i.quantity,
      confidence:
        i.source === "ai" && !i.customer_edited && i.confidence !== null ? Number(i.confidence) : null,
      staying: i.staying,
    })),
    table: volumeTable,
    boxesEstimate: q.boxes_estimate,
    specials: q.special_items as { type: "piano_upright" }[],
  });
  const analysis: QuoteAnalysis = {
    ...q.analysis,
    volume: {
      expectedM3: v.expectedM3,
      minM3: v.minM3,
      maxM3: v.maxM3,
      extraMinutes: v.extraMinutes,
      boxesUsed: v.boxesUsed,
      byRoom: v.byRoom,
    },
  };
  await tx.query("update public.quotes set analysis = $2::jsonb where id = $1", [
    quoteId,
    JSON.stringify(analysis),
  ]);
  return analysis;
}

export async function saveFinal(database: Database, m: MemberRef, quoteId: string, final: FinalQuote) {
  await database.asUser(m.userId, async (tx) => {
    await assertEditable(tx, m, quoteId);
    await tx.query("update public.quotes set final = $2::jsonb, updated_at = now() where id = $1", [
      quoteId,
      JSON.stringify(final),
    ]);
  });
}

/** Default final figures = the system's suggestion. */
export function defaultFinal(estimate: StoredEstimate | null): FinalQuote | null {
  if (!estimate) return null;
  return {
    hours: estimate.hours.total,
    men: estimate.men,
    truck: estimate.truck,
    priceCents: estimate.priceCents,
    notes: "",
  };
}
