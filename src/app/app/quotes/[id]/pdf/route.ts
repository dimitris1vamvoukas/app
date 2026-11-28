import { NextResponse } from "next/server";
import { z } from "zod";
import { getMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { storage } from "@/lib/storage";
import { renderQuotePdf } from "@/lib/pdf/quote-pdf";
import { buildPdfData } from "@/lib/server/quote-workflow";
import { getQuoteDetail } from "@/lib/server/quotes";
import { planFeatures } from "@/lib/billing/plans";

export const dynamic = "force-dynamic";

/**
 * Company-only PDF. For approved/sent quotes returns the stored PDF (exactly what the customer gets); otherwise
 * renders a live preview from the saved figures (or the system suggestion).
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const member = await getMember();
  if (!member) return new NextResponse("Unauthorised", { status: 401 });
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return new NextResponse("Not found", { status: 404 });
  const database = await db();
  const q = await getQuoteDetail(database, storage(), member, id);
  if (!q) return new NextResponse("Not found", { status: 404 });

  let pdf: Buffer | null = null;
  if (q.pdfPath && ["approved", "sent", "accepted", "rejected"].includes(q.status))
    pdf = await storage().get(q.pdfPath);
  if (!pdf) {
    const features = await planFeatures(database, member.companyId);
    pdf = await renderQuotePdf(
      await buildPdfData({ db: database, storage: storage() }, member, id, undefined, {
        includeLogo: features.customLogo,
      }),
    );
  }
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${q.reference}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
