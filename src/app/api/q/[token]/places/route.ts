import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { customerContext } from "@/lib/server/customer";
import { places } from "@/lib/services/places";
import { rateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const query = z.object({
  input: z.string().trim().max(120).optional(),
  placeId: z.string().max(300).optional(),
  session: z.string().regex(/^[A-Za-z0-9-]{8,64}$/),
});

/** Address autocomplete proxy for the customer flow (keeps the Maps key server-side, rate-limited per link). */
export async function GET(req: NextRequest, ctx: { params: Promise<{ token: string }> }) {
  const c = await customerContext((await ctx.params).token);
  if (c.status !== "ok") return NextResponse.json({ error: "invalid_link" }, { status: 404 });
  if (!rateLimit(`places:${c.quoteId}`, 120, 60_000).ok)
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
  const parsed = query.safeParse(Object.fromEntries(req.nextUrl.searchParams));
  if (!parsed.success) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    if (parsed.data.placeId) {
      return NextResponse.json({ place: await places().details(parsed.data.placeId, parsed.data.session) });
    }
    return NextResponse.json({
      suggestions: await places().autocomplete(parsed.data.input ?? "", parsed.data.session),
    });
  } catch {
    return NextResponse.json({ suggestions: [] });
  }
}
