import { NextResponse } from "next/server";
import { readOutbox } from "@/lib/services/outbox";

export const dynamic = "force-dynamic";

/** Mock SMS/email outbox. Only available in development and in the e2e test server — never in production. */
export async function GET() {
  const enabled = process.env.NODE_ENV === "development" || process.env.E2E === "1";
  if (!enabled || process.env.VERCEL) return new NextResponse("Not found", { status: 404 });
  return NextResponse.json(await readOutbox());
}
