import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { handleStripeEvent, verifyStripeEvent } from "@/lib/billing/webhooks";

export const dynamic = "force-dynamic";

/** Stripe webhook endpoint. Every event must carry a valid Stripe-Signature for STRIPE_WEBHOOK_SECRET. */
export async function POST(req: NextRequest) {
  const secret = env().STRIPE_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "webhooks not configured" }, { status: 503 });
  const raw = await req.text();
  if (raw.length > 1_000_000) return NextResponse.json({ error: "too large" }, { status: 413 });
  let event;
  try {
    event = verifyStripeEvent(raw, req.headers.get("stripe-signature"), secret);
  } catch {
    return NextResponse.json({ error: "invalid signature" }, { status: 400 });
  }
  try {
    const result = await handleStripeEvent(await db(), event);
    return NextResponse.json({ received: true, result });
  } catch (err) {
    console.error("stripe webhook failed", event.type, err instanceof Error ? err.message : err);
    return NextResponse.json({ error: "processing failed" }, { status: 500 }); // Stripe will retry
  }
}
