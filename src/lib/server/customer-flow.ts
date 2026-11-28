import type { Database } from "@/lib/db/database";
import type { StorageProvider } from "@/lib/storage";
import type { Access, CustomerStep, Place, SpecialItem } from "@/lib/validation/customer";

export const MAX_ROOMS = 30;

export interface CustomerPhoto {
  id: string;
  url: string;
  status: string;
}

export interface CustomerItem {
  id: string;
  roomId: string;
  label: string;
  quantity: number;
  staying: boolean;
  source: string;
  volumeKey: string | null;
  confidence: number | null;
}

export interface CustomerRoom {
  id: string;
  name: string;
  detectionStatus: string;
  photos: CustomerPhoto[];
  items: CustomerItem[];
}

export interface CustomerState {
  status: string;
  step: CustomerStep;
  customerName: string;
  origin: Place | null;
  destination: Place | null;
  moveDate: string | null;
  originAccess: Access | null;
  destinationAccess: Access | null;
  specials: SpecialItem[];
  boxes: number | null;
  rooms: CustomerRoom[];
  catalog: { key: string; label: string }[];
  hasAudio: boolean;
}

function toIsoDate(v: unknown): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v).slice(0, 10);
}

/** Everything the customer flow needs, read under the customer's RLS context. */
export async function loadCustomerState(
  database: Database,
  store: Pick<StorageProvider, "signedUrl">,
  quoteId: string,
): Promise<CustomerState> {
  const data = await database.asCustomer(quoteId, async (tx) => {
    const [q] = await tx.query<{
      status: string;
      customer_step: string;
      customer_name: string;
      origin: Place | null;
      destination: Place | null;
      move_date: unknown;
      origin_access: Access | null;
      destination_access: Access | null;
      special_items: SpecialItem[];
      boxes_estimate: number | null;
      company_id: string;
    }>(
      `select status, customer_step, customer_name, origin, destination, move_date, origin_access, destination_access,
              special_items, boxes_estimate, company_id
         from public.quotes where id = $1`,
      [quoteId],
    );
    if (!q) throw new Error("quote not found");
    const rooms = await tx.query<{ id: string; name: string; detection_status: string }>(
      "select id, name, detection_status from public.rooms where quote_id = $1 order by position, created_at",
      [quoteId],
    );
    const photos = await tx.query<{ id: string; room_id: string; storage_path: string; status: string }>(
      "select id, room_id, storage_path, status from public.photos where quote_id = $1 and status <> 'deleted' order by uploaded_at",
      [quoteId],
    );
    const items = await tx.query<{
      id: string;
      room_id: string;
      label: string;
      quantity: number;
      staying: boolean;
      source: string;
      volume_key: string | null;
      confidence: string | number | null;
    }>(
      `select id, room_id, label, quantity, staying, source, volume_key, confidence
         from public.items where quote_id = $1 order by created_at, label`,
      [quoteId],
    );
    const catalog = await tx.query<{ key: string; label: string }>(
      "select key, label from public.volume_table where company_id = $1 order by label",
      [q.company_id],
    );
    const audio = await tx.query("select id from public.audio_notes where quote_id = $1 limit 1", [quoteId]);
    return { q, rooms, photos, items, catalog, hasAudio: audio.length > 0 };
  });

  const photoUrls = new Map<string, string>();
  for (const p of data.photos) photoUrls.set(p.id, await store.signedUrl(p.storage_path, 3600));

  return {
    status: data.q.status,
    step: data.q.customer_step as CustomerStep,
    customerName: data.q.customer_name,
    origin: data.q.origin,
    destination: data.q.destination,
    moveDate: toIsoDate(data.q.move_date),
    originAccess: data.q.origin_access,
    destinationAccess: data.q.destination_access,
    specials: data.q.special_items ?? [],
    boxes: data.q.boxes_estimate,
    hasAudio: data.hasAudio,
    catalog: data.catalog,
    rooms: data.rooms.map((r) => ({
      id: r.id,
      name: r.name,
      detectionStatus: r.detection_status,
      photos: data.photos
        .filter((p) => p.room_id === r.id)
        .map((p) => ({ id: p.id, url: photoUrls.get(p.id)!, status: p.status })),
      items: data.items
        .filter((i) => i.room_id === r.id)
        .map((i) => ({
          id: i.id,
          roomId: i.room_id,
          label: i.label,
          quantity: i.quantity,
          staying: i.staying,
          source: i.source,
          volumeKey: i.volume_key,
          confidence: i.confidence === null ? null : Number(i.confidence),
        })),
    })),
  };
}

export async function saveMove(
  database: Database,
  quoteId: string,
  v: { origin: Place; destination: Place; moveDate: string | null },
) {
  await database.asCustomer(quoteId, (tx) =>
    tx.query(
      "update public.quotes set origin = $2::jsonb, destination = $3::jsonb, move_date = $4::date where id = $1",
      [quoteId, JSON.stringify(v.origin), JSON.stringify(v.destination), v.moveDate],
    ),
  );
}

export async function setStep(database: Database, quoteId: string, step: CustomerStep) {
  await database.asCustomer(quoteId, (tx) =>
    tx.query("update public.quotes set customer_step = $2 where id = $1", [quoteId, step]),
  );
}

export async function addRoom(database: Database, quoteId: string, name: string): Promise<string | null> {
  return database.asCustomer(quoteId, async (tx) => {
    const [count] = await tx.query<{ n: number }>(
      "select count(*)::int as n from public.rooms where quote_id = $1",
      [quoteId],
    );
    if ((count?.n ?? 0) >= MAX_ROOMS) return null;
    const [r] = await tx.query<{ id: string }>(
      `insert into public.rooms (quote_id, company_id, name, position)
       select $1, q.company_id, $2, $3 from public.quotes q where q.id = $1 returning id`,
      [quoteId, name, count?.n ?? 0],
    );
    return r?.id ?? null;
  });
}

export async function removeRoom(
  database: Database,
  store: Pick<StorageProvider, "remove">,
  quoteId: string,
  roomId: string,
) {
  const paths = await database.asCustomer(quoteId, async (tx) => {
    const photos = await tx.query<{ storage_path: string }>(
      "select storage_path from public.photos where room_id = $1 and quote_id = $2",
      [roomId, quoteId],
    );
    await tx.query("delete from public.rooms where id = $1 and quote_id = $2", [roomId, quoteId]);
    return photos.map((p) => p.storage_path);
  });
  await store.remove(paths).catch(() => undefined);
}

export async function saveAccess(
  database: Database,
  quoteId: string,
  v: { origin: Access; destination: Access },
) {
  await database.asCustomer(quoteId, (tx) =>
    tx.query(
      "update public.quotes set origin_access = $2::jsonb, destination_access = $3::jsonb where id = $1",
      [quoteId, JSON.stringify(v.origin), JSON.stringify(v.destination)],
    ),
  );
}

export async function saveSpecials(database: Database, quoteId: string, specials: SpecialItem[]) {
  await database.asCustomer(quoteId, (tx) =>
    tx.query("update public.quotes set special_items = $2::jsonb where id = $1", [
      quoteId,
      JSON.stringify(specials),
    ]),
  );
}

export async function saveBoxes(database: Database, quoteId: string, boxes: number) {
  await database.asCustomer(quoteId, (tx) =>
    tx.query("update public.quotes set boxes_estimate = $2 where id = $1", [quoteId, boxes]),
  );
}

export async function updateItem(
  database: Database,
  quoteId: string,
  v: { itemId: string; quantity?: number; staying?: boolean },
) {
  await database.asCustomer(quoteId, (tx) =>
    tx.query(
      `update public.items set quantity = coalesce($3, quantity), staying = coalesce($4, staying), customer_edited = true
        where id = $1 and quote_id = $2`,
      [v.itemId, quoteId, v.quantity ?? null, v.staying ?? null],
    ),
  );
}

export async function addItem(
  database: Database,
  quoteId: string,
  v: { roomId: string; label: string; volumeKey: string | null; quantity: number },
): Promise<string | null> {
  const rows = await database.asCustomer(quoteId, (tx) =>
    tx.query<{ id: string }>(
      `insert into public.items (room_id, quote_id, company_id, volume_key, label, quantity, source, customer_edited)
       select $1, $2, q.company_id, $3, $4, $5, 'customer', true from public.quotes q where q.id = $2 returning id`,
      [v.roomId, quoteId, v.volumeKey, v.label, v.quantity],
    ),
  );
  return rows[0]?.id ?? null;
}

/** Marks rooms whose photos changed since their last detection as pending; returns their ids for enqueueing. */
export async function roomsNeedingDetection(database: Database, quoteId: string): Promise<string[]> {
  const rows = await database.asSystem((tx) =>
    tx.query<{ id: string }>(
      `update public.rooms r set detection_status = 'pending'
        where r.quote_id = $1
          and exists (select 1 from public.photos p where p.room_id = r.id and p.status <> 'deleted')
          and (r.detected_version is distinct from r.photos_version)
          and r.detection_status not in ('pending', 'running')
        returning r.id`,
      [quoteId],
    ),
  );
  return rows.map((r) => r.id);
}

export interface SubmitCheck {
  ok: boolean;
  missing: ("addresses" | "photos" | "privacy")[];
}

export async function submitQuote(
  database: Database,
  quoteId: string,
  privacyAccepted: boolean,
): Promise<SubmitCheck> {
  return database.asSystem(async (tx) => {
    const [q] = await tx.query<{ status: string; origin: unknown; destination: unknown; photos: number }>(
      `select q.status, q.origin, q.destination,
              (select count(*)::int from public.photos p where p.quote_id = q.id and p.status <> 'deleted') as photos
         from public.quotes q where q.id = $1 for update`,
      [quoteId],
    );
    if (!q) return { ok: false, missing: [] };
    const missing: SubmitCheck["missing"] = [];
    if (!q.origin || !q.destination) missing.push("addresses");
    if (q.photos < 1) missing.push("photos");
    if (!privacyAccepted) missing.push("privacy");
    if (q.status !== "awaiting_customer") return { ok: false, missing };
    if (missing.length) return { ok: false, missing };
    await tx.query(
      `update public.quotes set status = 'analysing', customer_step = 'done', privacy_accepted_at = now(),
         submitted_at = now(), updated_at = now() where id = $1`,
      [quoteId],
    );
    return { ok: true, missing: [] };
  });
}
