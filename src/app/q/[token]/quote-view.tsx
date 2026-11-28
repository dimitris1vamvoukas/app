"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, FileText, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, Card, CardContent } from "@/components/ui/card";
import { Label, Textarea } from "@/components/ui/input";
import { fill, t } from "@/lib/i18n";
import { formatCents, formatHours } from "@/lib/format";
import type { CustomerQuoteView } from "@/lib/server/customer-quote";
import { respondAction } from "./actions";

export function QuoteView({
  token,
  quote,
  companyName,
  validUntil,
}: {
  token: string;
  quote: CustomerQuoteView;
  companyName: string;
  validUntil: string | null;
}) {
  const [status, setStatus] = useState(quote.status);
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const pdf = `/api/q/${token}/pdf`;

  const respond = (accept: boolean) =>
    start(async () => {
      const r = await respondAction(token, accept, accept ? "" : note);
      if (r.ok) setStatus(r.status);
      else setError(t.common.error);
    });

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold">{t.quoteView.title}</h1>
        <p className="text-sm text-zinc-600">
          {fill(t.quoteView.from, { company: companyName })} · {quote.reference}
          {validUntil ? ` · ${fill(t.quoteView.validUntil, { date: validUntil })}` : ""}
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-2 pt-5">
          <div className="text-sm text-zinc-600">{t.quoteView.price}</div>
          <div className="text-3xl font-bold" data-testid="quote-price">
            {formatCents(quote.final.priceCents)}
          </div>
          <div className="text-sm text-zinc-700">
            {fill(t.quoteView.details, {
              men: quote.final.men,
              truck: quote.final.truck,
              hours: formatHours(quote.final.hours),
            })}
          </div>
          <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-900">
            {fill(t.quoteView.hoursNote, {
              rate: formatCents(quote.hourlyRateCents),
              fee: formatCents(quote.fixedFeeCents),
            })}
          </p>
          {quote.final.notes && <p className="text-sm text-zinc-700">{quote.final.notes}</p>}
          <div className="mt-2 flex gap-2">
            <Button asChild variant="outline" className="flex-1">
              <a href={pdf} target="_blank" rel="noreferrer">
                <FileText className="h-4 w-4" /> {t.quoteView.viewPdf}
              </a>
            </Button>
            <Button asChild variant="ghost" className="flex-1">
              <a href={`${pdf}?download=1`}>{t.quoteView.downloadPdf}</a>
            </Button>
          </div>
        </CardContent>
      </Card>

      <iframe
        src={pdf}
        title={t.quoteView.viewPdf}
        className="hidden h-[480px] w-full rounded-lg border border-zinc-200 sm:block"
      />

      {error && <Alert tone="danger">{error}</Alert>}

      {status === "sent" && !declining && (
        <div className="flex flex-col gap-2">
          <Button size="lg" disabled={pending} onClick={() => respond(true)}>
            {t.quoteView.accept}
          </Button>
          <Button size="lg" variant="outline" disabled={pending} onClick={() => setDeclining(true)}>
            {t.quoteView.decline}
          </Button>
        </div>
      )}

      {status === "sent" && declining && (
        <Card>
          <CardContent className="flex flex-col gap-3 pt-5">
            <h2 className="font-semibold">{t.quoteView.declineTitle}</h2>
            <Label htmlFor="decline-reason">{t.quoteView.declineReason}</Label>
            <Textarea
              id="decline-reason"
              rows={3}
              maxLength={1000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex gap-2">
              <Button variant="destructive" disabled={pending} onClick={() => respond(false)}>
                {t.quoteView.confirmDecline}
              </Button>
              <Button variant="ghost" disabled={pending} onClick={() => setDeclining(false)}>
                {t.quoteView.cancel}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {status === "accepted" && (
        <section className="flex flex-col items-center gap-2 py-6 text-center">
          <CheckCircle2 className="h-10 w-10 text-emerald-600" />
          <h2 className="text-xl font-semibold">{t.quoteView.acceptedTitle}</h2>
          <p className="text-zinc-700">{fill(t.quoteView.acceptedBody, { company: companyName })}</p>
        </section>
      )}
      {status === "rejected" && (
        <section className="flex flex-col items-center gap-2 py-6 text-center">
          <XCircle className="h-10 w-10 text-zinc-500" />
          <h2 className="text-xl font-semibold">{t.quoteView.declinedTitle}</h2>
          <p className="text-zinc-700">{fill(t.quoteView.declinedBody, { company: companyName })}</p>
        </section>
      )}
    </div>
  );
}
