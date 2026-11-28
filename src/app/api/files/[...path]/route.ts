import { NextResponse, type NextRequest } from "next/server";
import { assertSafePath, storage, verifyLocalSignature } from "@/lib/storage";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  webm: "audio/webm",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  ogg: "audio/ogg",
  pdf: "application/pdf",
  zip: "application/zip",
};

/** Serves local-storage files behind an HMAC signature that expires (local mode only). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ path: string[] }> }) {
  const s = storage();
  if (s.kind !== "local") return new NextResponse("Not found", { status: 404 });
  const objectPath = (await ctx.params).path.join("/");
  try {
    assertSafePath(objectPath);
  } catch {
    return new NextResponse("Not found", { status: 404 });
  }
  const exp = Number(req.nextUrl.searchParams.get("exp"));
  const sig = req.nextUrl.searchParams.get("sig") ?? "";
  if (!verifyLocalSignature(objectPath, exp, sig)) return new NextResponse("Link expired", { status: 403 });
  const data = await s.get(objectPath);
  if (!data) return new NextResponse("Not found", { status: 404 });
  const ext = objectPath.split(".").pop()?.toLowerCase() ?? "";
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": TYPES[ext] ?? "application/octet-stream",
      "Cache-Control": "private, max-age=300",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; media-src 'self'",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
