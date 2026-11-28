import type { Metadata } from "next";
import Link from "next/link";
import { requireMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { formatCents, formatDate, formatM3, formatPlainDate } from "@/lib/format";
import { t } from "@/lib/i18n";
import { listFilterSchema, listQuotes, type QuoteStatus } from "@/lib/server/quotes";
import { Badge } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { statusTone } from "@/components/app/status";

export const metadata: Metadata = { title: t.dashboard.title };

const FILTERS: (QuoteStatus | undefined)[] = [
  undefined,
  "pending_review",
  "approved",
  "sent",
  "accepted",
  "rejected",
  "awaiting_customer",
];

export default async function QuotesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const member = await requireMember();
  const filter = listFilterSchema.parse(await searchParams);
  const rows = await listQuotes(await db(), member, filter);
  const href = (status?: string) => {
    const p = new URLSearchParams();
    if (status) p.set("status", status);
    if (filter.q) p.set("q", filter.q);
    const s = p.toString();
    return s ? `/app?${s}` : "/app";
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t.dashboard.title}</h1>
        <Button asChild>
          <Link href="/app/requests/new">{t.nav.newRequest}</Link>
        </Button>
      </div>
      <form className="flex gap-2" action="/app" role="search">
        {filter.status && <input type="hidden" name="status" value={filter.status} />}
        <Input
          name="q"
          defaultValue={filter.q ?? ""}
          placeholder={t.dashboard.searchPlaceholder}
          aria-label={t.common.search}
        />
        <Button type="submit" variant="secondary">
          {t.common.search}
        </Button>
      </form>
      <nav className="flex flex-wrap gap-2" aria-label="Status filter">
        {FILTERS.map((s) => (
          <Link
            key={s ?? "all"}
            href={href(s)}
            className={cn(
              "rounded-full border px-3 py-1 text-sm",
              filter.status === s ? "border-zinc-900 bg-zinc-900 text-white" : "border-zinc-300 bg-white",
            )}
          >
            {s ? t.dashboard.statuses[s] : t.dashboard.all}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-300 bg-white p-8 text-center text-zinc-600">
          {t.dashboard.empty}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
          <table className="w-full min-w-[760px] text-sm" data-testid="quotes-table">
            <thead className="bg-zinc-50 text-left text-zinc-600">
              <tr>
                <th className="px-3 py-2">{t.dashboard.columns.reference}</th>
                <th className="px-3 py-2">{t.dashboard.columns.customer}</th>
                <th className="px-3 py-2">{t.dashboard.columns.move}</th>
                <th className="px-3 py-2">{t.dashboard.columns.date}</th>
                <th className="px-3 py-2">{t.dashboard.columns.volume}</th>
                <th className="px-3 py-2">{t.dashboard.columns.price}</th>
                <th className="px-3 py-2">{t.dashboard.columns.status}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-zinc-100 hover:bg-zinc-50">
                  <td className="px-3 py-2 font-medium">
                    <Link href={`/app/quotes/${r.id}`} className="underline">
                      {r.reference}
                    </Link>
                  </td>
                  <td className="px-3 py-2">
                    <div>{r.customerName}</div>
                    <div className="text-xs text-zinc-500">{formatDate(r.submittedAt ?? r.createdAt)}</div>
                  </td>
                  <td className="max-w-64 px-3 py-2 text-xs text-zinc-600">
                    {r.origin && r.destination ? `${r.origin} → ${r.destination}` : "—"}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {r.moveDate ? formatPlainDate(r.moveDate) : "—"}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {r.volumeM3 !== null ? formatM3(r.volumeM3) : "—"}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {r.priceCents !== null ? formatCents(r.priceCents, { whole: true }) : "—"}
                  </td>
                  <td className="px-3 py-2">
                    <Badge tone={statusTone(r.status)}>{t.dashboard.statuses[r.status]}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
