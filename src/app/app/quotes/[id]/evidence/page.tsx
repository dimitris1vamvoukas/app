import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { fill, t } from "@/lib/i18n";
import { formatDateTime } from "@/lib/format";
import { getQuoteDetail } from "@/lib/server/quotes";
import { storage } from "@/lib/storage";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = { title: t.dashboard.evidence };

export default async function EvidencePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const member = await requireMember();
  const q = await getQuoteDetail(await db(), storage(), member, id);
  if (!q) notFound();
  return (
    <div className="flex flex-col gap-4">
      <Link href={`/app/quotes/${q.id}`} className="text-sm underline">
        ← {q.reference}
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">
            {fill(t.dashboard.evidenceTitle, { reference: q.reference })}
          </h1>
          <p className="text-sm text-zinc-600">{t.dashboard.evidenceBody}</p>
        </div>
        <Button asChild>
          <a href={`/app/quotes/${q.id}/evidence/zip`} download>
            {t.dashboard.downloadZip}
          </a>
        </Button>
      </div>
      {q.rooms.map((room) => (
        <section key={room.id}>
          <h2 className="mb-2 font-semibold">{room.name}</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {room.photos.map((p) => (
              <figure
                key={p.id}
                className="overflow-hidden rounded-lg border border-zinc-200 bg-white"
                data-testid="evidence-photo"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- private signed URL */}
                <img src={p.url} alt={room.name} className="aspect-[4/3] w-full object-cover" />
                <figcaption className="p-2 text-xs text-zinc-600">
                  {fill(t.dashboard.uploadedAt, { date: formatDateTime(p.uploadedAt) })}
                  {p.status !== "ok" &&
                    ` · ${t.dashboard.photoStatus[p.status as keyof typeof t.dashboard.photoStatus] ?? p.status}`}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
