import { fill, t } from "@/lib/i18n";
import type { Branding } from "@/lib/server/customer";

export function BrandHeader({ branding }: { branding: Branding }) {
  return (
    <header className="flex items-center gap-3 border-b border-zinc-200 bg-white px-4 py-3">
      {branding.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element -- private signed URL
        <img src={branding.logoUrl} alt="" className="h-9 w-9 rounded object-contain" />
      )}
      <span className="font-semibold" data-testid="brand-name">
        {branding.companyName}
      </span>
    </header>
  );
}

export function LinkProblem({
  kind,
  branding,
}: {
  kind: "invalid" | "expired" | "rate_limited";
  branding?: Branding;
}) {
  const title = kind === "expired" ? t.link.expiredTitle : t.link.invalidTitle;
  const body =
    kind === "expired"
      ? fill(t.link.expiredBody, { company: branding?.companyName ?? "" })
      : kind === "rate_limited"
        ? t.link.tooMany
        : t.link.invalidBody;
  return (
    <div className="min-h-screen bg-zinc-50">
      {branding && <BrandHeader branding={branding} />}
      <main className="mx-auto max-w-md px-4 py-16 text-center">
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-zinc-600">{body}</p>
      </main>
    </div>
  );
}
