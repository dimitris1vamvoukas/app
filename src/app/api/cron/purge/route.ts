import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { storage } from "@/lib/storage";
import { purgeExpiredMedia } from "@/lib/retention/purge";
import { safeEqual } from "@/lib/tokens";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Daily retention job. Vercel Cron calls it with `Authorization: Bearer $CRON_SECRET`. */
export async function GET(req: NextRequest) {
  const secret = env().CRON_SECRET;
  if (!secret) return NextResponse.json({ error: "cron not configured" }, { status: 503 });
  const auth = req.headers.get("authorization") ?? "";
  if (!safeEqual(auth, `Bearer ${secret}`))
    return NextResponse.json({ error: "unauthorised" }, { status: 401 });
  const result = await purgeExpiredMedia({ db: await db(), storage: storage() });
  return NextResponse.json({ ok: true, ...result });
}
