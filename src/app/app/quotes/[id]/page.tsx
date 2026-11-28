import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { fill, t } from "@/lib/i18n";
import { formatAuMobile } from "@/lib/phone";
import { formatCents, formatDateTime, formatHours, formatKm, formatM3, formatPlainDate } from "@/lib/format";
import { defaultFinal, EDITABLE, getQuoteDetail } from "@/lib/server/quotes";
import { getSettings, loadVolumeTable } from "@/lib/server/settings";
import { storage } from "@/lib/storage";
import type { Access } from "@/lib/validation/customer";
import { Alert, Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { statusTone } from "@/components/app/status";
import { InventoryEditor } from "./inventory-editor";
import { FinalForm } from "./final-form";

export const metadata: Metadata = { title: "Quote" };

function accessText(a: Access | null) {
  if (!a) return "—";
  const parts = [
    t.customer.propertyTypes[a.propertyType],
    a.floor > 0
      ? `${fill(t.dashboard.access.floor, { n: a.floor })} (${a.lift ? t.dashboard.access.lift : t.dashboard.access.noLift})`
      : null,
    a.stairsFlights > 0 ? fill(t.dashboard.access.stairs, { n: a.stairsFlights }) : null,
    t.customer.parkingTypes[a.parking],
    fill(t.dashboard.access.carry, { m: a.carryMetres }),
  ].filter(Boolean);
  return parts.join(" · ") + (a.notes ? ` — “${a.notes}”` : "");
}

export default async function QuoteDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const member = await requireMember();
  const database = await db();
  const q = await getQuoteDetail(database, storage(), member, id);
  if (!q) notFound();
  const settings = await getSettings(member);
  const catalog = (await database.asUser(member.userId, (tx) => loadVolumeTable(tx, member.companyId))).map(
    (c) => ({
      key: c.key,
      label: c.label,
    }),
  );
  const editable = EDITABLE.includes(q.status);
  const est = q.estimate;
  const vol = q.analysis?.volume;
  const final = q.final ?? defaultFinal(est);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/app" className="text-sm underline">
          ← {t.dashboard.back}
        </Link>
        <h1 className="text-2xl font-semibold">
          {q.reference} · {q.customerName}
        </h1>
        <Badge tone={statusTone(q.status)} data-testid="quote-status">
          {t.dashboard.statuses[q.status]}
        </Badge>
        <Link href={`/app/quotes/${q.id}/evidence`} className="ml-auto text-sm underline">
          {t.dashboard.evidence}
        </Link>
      </div>

      {q.status === "accepted" && q.respondedAt && (
        <Alert tone="success">
          {fill(t.dashboard.responseAccepted, { date: formatDateTime(q.respondedAt) })}
        </Alert>
      )}
      {q.status === "rejected" && q.respondedAt && (
        <Alert tone="danger">
          {fill(t.dashboard.responseRejected, { date: formatDateTime(q.respondedAt) })}
        </Alert>
      )}
      {q.responseNote && (
        <Alert tone="info">{fill(t.dashboard.responseNote, { note: q.responseNote })}</Alert>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="flex flex-col gap-5 lg:col-span-2">
          <Card>
            <CardHeader>
              <CardTitle>{t.dashboard.routeAccess}</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <div className="text-xs uppercase text-zinc-500">{t.customer.from}</div>
                <div className="font-medium">{q.origin?.address ?? "—"}</div>
                <div className="text-zinc-600">{accessText(q.originAccess)}</div>
              </div>
              <div>
                <div className="text-xs uppercase text-zinc-500">{t.customer.to}</div>
                <div className="font-medium">{q.destination?.address ?? "—"}</div>
                <div className="text-zinc-600">{accessText(q.destinationAccess)}</div>
              </div>
              <div className="text-zinc-700">
                {t.customer.moveDate}: {q.moveDate ? formatPlainDate(q.moveDate) : t.pdf.dateTbc}
              </div>
              {est && (
                <div className="text-zinc-700" data-testid="route">
                  {fill(t.dashboard.distance, {
                    km: formatKm(est.route.distanceKm),
                    time: formatHours(est.route.durationMinutes / 60),
                  })}
                </div>
              )}
              <div className="text-zinc-700">
                {t.dashboard.customer}: {q.customerName} · {formatAuMobile(q.customerPhone)}
                {q.customerEmail ? ` · ${q.customerEmail}` : ""}
              </div>
              {(q.specials.length > 0 || q.boxes !== null) && (
                <div className="text-zinc-700">
                  {q.specials.length > 0 && (
                    <div>
                      {t.dashboard.specials}:{" "}
                      {q.specials
                        .map((s) => t.customer.specialTypes[s.type] + (s.notes ? ` (${s.notes})` : ""))
                        .join(", ")}
                    </div>
                  )}
                  {q.boxes !== null && <div>{fill(t.dashboard.boxes, { n: q.boxes })}</div>}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>{t.dashboard.warnings}</CardTitle>
            </CardHeader>
            <CardContent>
              {q.analysis?.warnings.length ? (
                <ul className="flex flex-col gap-1 text-sm" data-testid="warnings">
                  {q.analysis.warnings.map((w, i) => (
                    <li key={i} className="text-amber-800">
                      ⚠ {t.dashboard.warningText[w.code] ?? w.code}
                      {w.room ? ` — ${w.room}` : ""}
                      {w.detail && w.code !== "blurry_photo" && w.code !== "duplicate_photo"
                        ? `: ${w.detail}`
                        : ""}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-zinc-600">{t.dashboard.noWarnings}</p>
              )}
            </CardContent>
          </Card>

          <InventoryEditor quoteId={q.id} rooms={q.rooms} catalog={catalog} editable={editable} />

          {q.audio && (
            <Card>
              <CardHeader>
                <CardTitle>{t.dashboard.audio}</CardTitle>
              </CardHeader>
              <CardContent className="flex flex-col gap-3 text-sm">
                <audio controls src={q.audio.url} className="w-full" />
                {q.audio.transcript && (
                  <div>
                    <div className="text-xs uppercase text-zinc-500">{t.dashboard.transcript}</div>
                    <p className="whitespace-pre-wrap" data-testid="transcript">
                      {q.audio.transcript}
                    </p>
                  </div>
                )}
                {q.analysis?.audio?.applied.length ? (
                  <div>
                    <div className="text-xs uppercase text-zinc-500">{t.dashboard.audioApplied}</div>
                    <ul className="list-disc pl-5">
                      {q.analysis.audio.applied.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {q.analysis?.audio?.unmatched.length ? (
                  <div>
                    <div className="text-xs uppercase text-zinc-500">{t.dashboard.audioUnmatched}</div>
                    <ul className="list-disc pl-5">
                      {q.analysis.audio.unmatched.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {q.analysis?.audio?.notes.length ? (
                  <div>
                    <div className="text-xs uppercase text-zinc-500">{t.dashboard.audioNotes}</div>
                    <ul className="list-disc pl-5">
                      {q.analysis.audio.notes.map((a) => (
                        <li key={a}>{a}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          )}
        </div>

        <div className="flex flex-col gap-5">
          <Card>
            <CardHeader>
              <CardTitle>{t.dashboard.suggestion}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 text-sm" data-testid="suggestion">
              {vol && (
                <div className="flex justify-between">
                  <span className="text-zinc-600">{t.pdf.volume}</span>
                  <span>
                    {fill(t.dashboard.volumeRange, {
                      expected: formatM3(vol.expectedM3),
                      min: vol.minM3.toFixed(1),
                      max: vol.maxM3.toFixed(1),
                    })}
                  </span>
                </div>
              )}
              {est ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-zinc-600">{t.pdf.crew}</span>
                    <span>{fill(t.pdf.men, { n: est.men })}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-600">{t.pdf.truck}</span>
                    <span>
                      {est.truck}
                      {est.loads > 1 ? ` × ${est.loads}` : ""}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-600">{t.dashboard.load}</span>
                    <span>{formatHours(est.hours.load)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-600">{t.dashboard.travel}</span>
                    <span>{formatHours(est.hours.travel)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-600">{t.dashboard.unload}</span>
                    <span>{formatHours(est.hours.unload)}</span>
                  </div>
                  {est.hours.extra > 0 && (
                    <div className="flex justify-between">
                      <span className="text-zinc-600">{t.dashboard.extra}</span>
                      <span>{formatHours(est.hours.extra)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-medium">
                    <span>{t.dashboard.totalHours}</span>
                    <span>{formatHours(est.hours.total)}</span>
                  </div>
                  <div className="mt-2 flex justify-between text-base font-semibold">
                    <span>{t.dashboard.suggestedPrice}</span>
                    <span data-testid="suggested-price">{formatCents(est.priceCents)}</span>
                  </div>
                  <div className="text-right text-xs text-zinc-500">
                    {fill(t.dashboard.priceRange, {
                      min: formatCents(est.priceRangeCents[0], { whole: true }),
                      max: formatCents(est.priceRangeCents[1], { whole: true }),
                    })}
                  </div>
                </>
              ) : (
                <p className="text-zinc-600">{t.dashboard.statuses[q.status]}</p>
              )}
            </CardContent>
          </Card>

          {final && (
            <FinalForm
              quoteId={q.id}
              status={q.status}
              editable={editable}
              initial={final}
              hasEmail={!!q.customerEmail}
              rates={{
                hourlyRateCents: settings.hourlyRateCents,
                fixedFeeCents: settings.fixedFeeCents,
                extraManHourlyCents: settings.extraManHourlyCents,
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
