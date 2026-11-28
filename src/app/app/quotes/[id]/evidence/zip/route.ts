import { NextResponse } from "next/server";
import JSZip from "jszip";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { formatDateTime } from "@/lib/format";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function csvCell(v: string) {
  // Quote and neutralise spreadsheet formulas (CSV injection).
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return `"${safe.replace(/"/g, '""')}"`;
}

function safeName(s: string) {
  return (
    s
      .replace(/[^a-zA-Z0-9 _-]/g, "")
      .trim()
      .replace(/\s+/g, "-")
      .slice(0, 40) || "room"
  );
}

/** ZIP with every photo (organised by room), a manifest with upload times, and the voice-note transcript. */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const member = await getMember();
  if (!member) return new NextResponse("Unauthorised", { status: 401 });
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const database = await db();
  const data = await database.asUser(member.userId, async (tx) => {
    const [q] = await tx.query<{ reference: string; customer_name: string }>(
      "select reference, customer_name from public.quotes where id = $1 and company_id = $2",
      [id, member.companyId],
    );
    if (!q) return null;
    const photos = await tx.query<{
      storage_path: string;
      room_name: string;
      uploaded_at: Date;
      status: string;
      id: string;
    }>(
      `select p.id, p.storage_path, r.name as room_name, p.uploaded_at, p.status
         from public.photos p join public.rooms r on r.id = p.room_id
        where p.quote_id = $1 and p.status <> 'deleted' order by r.position, p.uploaded_at`,
      [id],
    );
    const [audio] = await tx.query<{ transcript: string | null }>(
      "select transcript from public.audio_notes where quote_id = $1",
      [id],
    );
    return { q, photos, audio };
  });
  if (!data) return new NextResponse("Not found", { status: 404 });

  const zip = new JSZip();
  const rows = [["file", "room", "uploaded_at_sydney", "uploaded_at_utc", "status"].map(csvCell).join(",")];
  const counters = new Map<string, number>();
  for (const p of data.photos) {
    const bytes = await storage().get(p.storage_path);
    if (!bytes) continue;
    const room = safeName(p.room_name);
    const n = (counters.get(room) ?? 0) + 1;
    counters.set(room, n);
    const file = `${room}/${String(n).padStart(2, "0")}.jpg`;
    zip.file(file, bytes, { date: new Date(p.uploaded_at) });
    rows.push(
      [file, p.room_name, formatDateTime(p.uploaded_at), new Date(p.uploaded_at).toISOString(), p.status]
        .map(csvCell)
        .join(","),
    );
  }
  zip.file("manifest.csv", rows.join("\n") + "\n");
  if (data.audio?.transcript) zip.file("voice-note-transcript.txt", data.audio.transcript);
  const out = await zip.generateAsync({ type: "uint8array", compression: "STORE" });
  return new NextResponse(new Blob([out as BlobPart]), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${safeName(data.q.reference)}-evidence.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
