import type { Metadata } from "next";
import { db } from "@/lib/db";
import { customerContext } from "@/lib/server/customer";
import { loadCustomerState } from "@/lib/server/customer-flow";
import { storage } from "@/lib/storage";
import { BrandHeader, LinkProblem } from "./link-states";
import { CustomerFlow } from "./flow";
import { QuoteView } from "./quote-view";
import { loadCustomerQuote, VIEWABLE_STATUSES } from "@/lib/server/customer-quote";
import { QUOTE_VALID_DAYS } from "@/lib/server/quote-workflow";
import { formatDate } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function CustomerLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await customerContext(token);
  if (ctx.status === "invalid" || ctx.status === "rate_limited") return <LinkProblem kind={ctx.status} />;
  if (ctx.status === "expired") return <LinkProblem kind="expired" branding={ctx.branding} />;
  const database = await db();
  if ((VIEWABLE_STATUSES as readonly string[]).includes(ctx.quoteStatus)) {
    const quote = await loadCustomerQuote(database, ctx.quoteId);
    if (quote) {
      const validUntil = quote.approvedAt
        ? formatDate(new Date(new Date(quote.approvedAt).getTime() + QUOTE_VALID_DAYS * 86400_000))
        : null;
      return (
        <div className="min-h-screen bg-zinc-50">
          <BrandHeader branding={ctx.branding} />
          <main className="mx-auto max-w-2xl px-4 py-6">
            <QuoteView
              token={token}
              quote={quote}
              companyName={ctx.branding.companyName}
              validUntil={validUntil}
            />
          </main>
        </div>
      );
    }
  }
  const state = await loadCustomerState(database, storage(), ctx.quoteId);
  return (
    <div className="min-h-screen bg-zinc-50">
      <BrandHeader branding={ctx.branding} />
      <main className="mx-auto max-w-md px-4 py-6">
        <CustomerFlow token={token} initial={state} companyName={ctx.branding.companyName} />
      </main>
    </div>
  );
}
