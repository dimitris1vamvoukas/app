import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  const database = await db();
  const [row] = await database.asSystem((tx) => tx.query<{ ok: number }>("select 1 as ok"));
  return NextResponse.json({ ok: row?.ok === 1, db: database.driver.kind });
}
