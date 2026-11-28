import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { customerContext } from "@/lib/server/customer";
import { VIEWABLE_STATUSES } from "@/lib/server/customer-quote";
import { storage } from "@/lib/storage";

export const dynamic = "force-dynamic";

/** The approved PDF, for the customer holding a valid quote link. */
export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const c = await customerContext((await ctx.params).token);
  if (c.status !== "ok" || !(VIEWABLE_STATUSES as readonly string[]).includes(c.quoteStatus)) {
    return new NextResponse("Not found", { status: 404 });
  }
  const database = await db();
  const [q] = await database.asSystem((tx) =>
    tx.query<{ pdf_path: string | null; reference: string }>(
      "select pdf_path, reference from public.quotes where id = $1",
      [c.quoteId],
    ),
  );
  const pdf = q?.pdf_path ? await storage().get(q.pdf_path) : null;
  if (!q || !pdf) return new NextResponse("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.has("download");
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${q.reference.replace(/[^\w-]/g, "")}.pdf"`,
      "Cache-Control": "private, no-store",
      "X-Frame-Options": "SAMEORIGIN",
    },
  });
}
