import type { Metadata } from "next";
import { customerContext } from "@/lib/server/customer";
import { BrandHeader, LinkProblem } from "./link-states";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function CustomerLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ctx = await customerContext(token);
  if (ctx.status === "invalid" || ctx.status === "rate_limited") return <LinkProblem kind={ctx.status} />;
  if (ctx.status === "expired") return <LinkProblem kind="expired" branding={ctx.branding} />;
  return (
    <div className="min-h-screen bg-zinc-50">
      <BrandHeader branding={ctx.branding} />
      <main className="mx-auto max-w-md px-4 py-8">
        <h1 className="text-xl font-semibold">Welcome</h1>
      </main>
    </div>
  );
}
