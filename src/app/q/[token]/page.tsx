import type { Metadata } from "next";
import { db } from "@/lib/db";
import { customerContext } from "@/lib/server/customer";
import { loadCustomerState } from "@/lib/server/customer-flow";
import { storage } from "@/lib/storage";
import { BrandHeader, LinkProblem } from "./link-states";
import { CustomerFlow } from "./flow";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function CustomerLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await customerContext(token);
  if (ctx.status === "invalid" || ctx.status === "rate_limited") return <LinkProblem kind={ctx.status} />;
  if (ctx.status === "expired") return <LinkProblem kind="expired" branding={ctx.branding} />;
  const state = await loadCustomerState(await db(), storage(), ctx.quoteId);
  return (
    <div className="min-h-screen bg-zinc-50">
      <BrandHeader branding={ctx.branding} />
      <main className="mx-auto max-w-md px-4 py-6">
        <CustomerFlow token={token} initial={state} companyName={ctx.branding.companyName} />
      </main>
    </div>
  );
}
