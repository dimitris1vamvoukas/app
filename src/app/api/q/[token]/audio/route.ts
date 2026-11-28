import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { customerContext } from "@/lib/server/customer";
import { storage } from "@/lib/storage";
import { AUDIO_MAX_BYTES, AUDIO_MAX_SECONDS, sniffAudio } from "@/lib/audio/validate";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status });
}

/** Optional voice note (≤ 2 minutes). Replaces any previous note for this quote. */
export async function POST(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const c = await customerContext((await ctx.params).token);
  if (c.status !== "ok") return json({ error: "invalid_link" }, 404);
  if (c.quoteStatus !== "awaiting_customer") return json({ error: "already_submitted" }, 409);
  if (!rateLimit(`audio:${c.quoteId}`, 10, 10 * 60_000).ok) return json({ error: "rate_limited" }, 429);
  if (Number(req.headers.get("content-length") ?? "0") > AUDIO_MAX_BYTES + 64 * 1024)
    return json({ error: "too_large" }, 413);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "bad_request" }, 400);
  }
  const file = form.get("file");
  const duration = z.coerce
    .number()
    .min(0.5)
    .max(AUDIO_MAX_SECONDS + 5)
    .safeParse(form.get("duration"));
  if (!(file instanceof File) || !duration.success) return json({ error: "bad_request" }, 400);
  if (file.size > AUDIO_MAX_BYTES) return json({ error: "too_large" }, 413);
  const buf = Buffer.from(await file.arrayBuffer());
  const kind = sniffAudio(buf);
  if (!kind) return json({ error: "invalid_audio" }, 415);

  const path = `quotes/${c.quoteId}/audio/${randomUUID()}.${kind.ext}`;
  await storage().put(path, buf, kind.contentType);
  const database = await db();
  const old = await database.asCustomer(c.quoteId, async (tx) => {
    const prev = await tx.query<{ storage_path: string }>(
      "delete from public.audio_notes where quote_id = $1 returning storage_path",
      [c.quoteId],
    );
    await tx.query(
      `insert into public.audio_notes (quote_id, company_id, storage_path, content_type, bytes, duration_seconds)
       select $1, q.company_id, $2, $3, $4, $5 from public.quotes q where q.id = $1`,
      [c.quoteId, path, kind.contentType, buf.length, Math.min(duration.data, AUDIO_MAX_SECONDS)],
    );
    return prev.map((p) => p.storage_path);
  });
  await storage()
    .remove(old)
    .catch(() => undefined);
  return json({ ok: true });
}

export async function DELETE(_req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const c = await customerContext((await ctx.params).token);
  if (c.status !== "ok") return json({ error: "invalid_link" }, 404);
  const database = await db();
  const old = await database.asCustomer(c.quoteId, (tx) =>
    tx.query<{ storage_path: string }>(
      "delete from public.audio_notes where quote_id = $1 returning storage_path",
      [c.quoteId],
    ),
  );
  await storage()
    .remove(old.map((o) => o.storage_path))
    .catch(() => undefined);
  return json({ ok: true });
}
