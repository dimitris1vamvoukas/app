import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { customerContext } from "@/lib/server/customer";
import {
  PHOTO_MAX_UPLOAD_BYTES,
  PHOTOS_PER_QUOTE,
  PHOTOS_PER_ROOM,
  processPhoto,
} from "@/lib/images/process";
import { storage } from "@/lib/storage";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const fields = z.object({ roomId: z.uuid(), clientId: z.uuid() });

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status });
}

/** Upload one photo for a room. Idempotent on clientId so the browser can safely retry on bad signal. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const c = await customerContext((await ctx.params).token);
  if (c.status !== "ok") return json({ error: "invalid_link" }, 404);
  if (c.quoteStatus !== "awaiting_customer") return json({ error: "already_submitted" }, 409);
  if (!rateLimit(`upload:${c.quoteId}`, 200, 10 * 60_000).ok) return json({ error: "rate_limited" }, 429);

  const length = Number(req.headers.get("content-length") ?? "0");
  if (length > PHOTO_MAX_UPLOAD_BYTES + 64 * 1024) return json({ error: "too_large" }, 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const parsed = fields.safeParse({ roomId: form.get("roomId"), clientId: form.get("clientId") });
  const file = form.get("file");
  if (!parsed.success || !(file instanceof File)) return json({ error: "bad_request" }, 400);
  if (file.size > PHOTO_MAX_UPLOAD_BYTES) return json({ error: "too_large" }, 413);
  const { roomId, clientId } = parsed.data;

  const database = await db();
  const pre = await database.asCustomer(c.quoteId, async (tx) => {
    const [existing] = await tx.query<{ id: string }>(
      "select id from public.photos where quote_id = $1 and client_id = $2",
      [c.quoteId, clientId],
    );
    const [room] = await tx.query<{ id: string; n: number }>(
      `select r.id, (select count(*)::int from public.photos p where p.room_id = r.id and p.status <> 'deleted') as n
         from public.rooms r where r.id = $1 and r.quote_id = $2`,
      [roomId, c.quoteId],
    );
    const [total] = await tx.query<{ n: number }>(
      "select count(*)::int as n from public.photos where quote_id = $1 and status <> 'deleted'",
      [c.quoteId],
    );
    return { existing, room, total: total?.n ?? 0 };
  });
  if (pre.existing) return json({ id: pre.existing.id, duplicate: true });
  if (!pre.room) return json({ error: "room_not_found" }, 404);
  if (pre.room.n >= PHOTOS_PER_ROOM || pre.total >= PHOTOS_PER_QUOTE)
    return json({ error: "too_many_photos" }, 422);

  const processed = await processPhoto(Buffer.from(await file.arrayBuffer()));
  if (!processed) return json({ error: "invalid_image" }, 415);

  const path = `quotes/${c.quoteId}/${roomId}/${randomUUID()}.jpg`;
  await storage().put(path, processed.jpeg, "image/jpeg");
  const rows = await database.asCustomer(c.quoteId, (tx) =>
    tx.query<{ id: string }>(
      `insert into public.photos (room_id, quote_id, company_id, storage_path, content_type, bytes, width, height,
         blur_score, phash, client_id)
       select $1, $2, q.company_id, $3, 'image/jpeg', $4, $5, $6, $7, $8, $9 from public.quotes q where q.id = $2
       on conflict (quote_id, client_id) where client_id is not null do nothing
       returning id`,
      [
        roomId,
        c.quoteId,
        path,
        processed.jpeg.length,
        processed.width,
        processed.height,
        processed.blurScore,
        processed.phash,
        clientId,
      ],
    ),
  );
  if (!rows[0]) {
    // Lost a race with a concurrent retry of the same photo.
    await storage()
      .remove([path])
      .catch(() => undefined);
    return json({ duplicate: true });
  }
  await database.asSystem((tx) =>
    tx.query("update public.rooms set photos_version = photos_version + 1 where id = $1", [roomId]),
  );
  return json({ id: rows[0].id, url: await storage().signedUrl(path, 3600) });
}

/** Remove a photo (customer changed their mind) while the quote is still open. */
export async function DELETE(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const c = await customerContext((await ctx.params).token);
  if (c.status !== "ok") return json({ error: "invalid_link" }, 404);
  const photoId = z.uuid().safeParse(req.nextUrl.searchParams.get("photoId"));
  if (!photoId.success) return json({ error: "bad_request" }, 400);
  const database = await db();
  const rows = await database.asCustomer(c.quoteId, (tx) =>
    tx.query<{ storage_path: string; room_id: string }>(
      "delete from public.photos where id = $1 and quote_id = $2 returning storage_path, room_id",
      [photoId.data, c.quoteId],
    ),
  );
  if (!rows[0]) return json({ error: "not_found" }, 404);
  await storage()
    .remove([rows[0].storage_path])
    .catch(() => undefined);
  await database.asSystem((tx) =>
    tx.query("update public.rooms set photos_version = photos_version + 1 where id = $1", [rows[0]!.room_id]),
  );
  return json({ ok: true });
}
