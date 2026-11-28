"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Alert, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, Textarea } from "@/components/ui/input";
import { fill, t } from "@/lib/i18n";
import { formatCents } from "@/lib/format";
import { priceCents, type Rates } from "@/lib/pricing/estimate";
import type { FinalQuote, QuoteStatus } from "@/lib/server/quotes";
import { approveAction, saveFinalAction, sendAction } from "./actions";

export function FinalForm({
  quoteId,
  status,
  editable,
  initial,
  rates,
  hasEmail,
}: {
  quoteId: string;
  status: QuoteStatus;
  editable: boolean;
  initial: FinalQuote;
  rates: Rates;
  hasEmail: boolean;
}) {
  const [v, setV] = useState({
    hours: String(initial.hours),
    men: String(initial.men),
    truck: initial.truck,
    price: (initial.priceCents / 100).toFixed(2),
    notes: initial.notes,
  });
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [pending, start] = useTransition();

  const payload = (): FinalQuote => ({
    hours: Number(v.hours),
    men: Number(v.men),
    truck: v.truck,
    priceCents: Math.round(Number(v.price.replace(/[$,]/g, "")) * 100),
    notes: v.notes,
  });
  const calculated = priceCents(Number(v.hours) || 0, Number(v.men) || 2, rates);
  const act = (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, after?: () => void) =>
    start(async () => {
      const r = await fn();
      setMsg(
        r.ok
          ? { tone: "success", text: r.message ?? t.dashboard.saved }
          : { tone: "danger", text: r.error ?? t.common.error },
      );
      if (r.ok) after?.();
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.dashboard.finalTitle}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-1">
            <Label htmlFor="final-hours">{t.dashboard.finalHours}</Label>
            <Input
              id="final-hours"
              type="number"
              step="0.25"
              min="0.25"
              disabled={!editable}
              value={v.hours}
              onChange={(e) => setV({ ...v, hours: e.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="final-men">{t.dashboard.finalMen}</Label>
            <Input
              id="final-men"
              type="number"
              min="1"
              max="20"
              disabled={!editable}
              value={v.men}
              onChange={(e) => setV({ ...v, men: e.target.value })}
            />
          </div>
          <div className="col-span-2 flex flex-col gap-1">
            <Label htmlFor="final-truck">{t.dashboard.finalTruck}</Label>
            <Input
              id="final-truck"
              disabled={!editable}
              value={v.truck}
              maxLength={60}
              onChange={(e) => setV({ ...v, truck: e.target.value })}
            />
          </div>
          <div className="col-span-2 flex flex-col gap-1">
            <Label htmlFor="final-price">{t.dashboard.finalPrice}</Label>
            <div className="flex gap-2">
              <Input
                id="final-price"
                inputMode="decimal"
                disabled={!editable}
                value={v.price}
                onChange={(e) => setV({ ...v, price: e.target.value })}
              />
              {editable && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-10"
                  onClick={() => setV({ ...v, price: (calculated / 100).toFixed(2) })}
                >
                  {t.dashboard.useCalculated} ({formatCents(calculated, { whole: true })})
                </Button>
              )}
            </div>
          </div>
          <div className="col-span-2 flex flex-col gap-1">
            <Label htmlFor="final-notes">{t.dashboard.finalNotes}</Label>
            <Textarea
              id="final-notes"
              rows={3}
              maxLength={1000}
              disabled={!editable}
              value={v.notes}
              onChange={(e) => setV({ ...v, notes: e.target.value })}
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {editable && (
            <Button
              type="button"
              variant="secondary"
              disabled={pending}
              onClick={() => act(() => saveFinalAction(quoteId, payload()))}
            >
              {t.dashboard.saveDraft}
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() =>
              editable
                ? act(
                    () => saveFinalAction(quoteId, payload()),
                    () => window.open(`/app/quotes/${quoteId}/pdf`, "_blank"),
                  )
                : window.open(`/app/quotes/${quoteId}/pdf`, "_blank")
            }
          >
            {t.dashboard.previewPdf}
          </Button>
          {editable && (
            <Button
              type="button"
              disabled={pending}
              onClick={() => act(() => approveAction(quoteId, payload()))}
            >
              {t.dashboard.approve}
            </Button>
          )}
        </div>
        {(status === "approved" || status === "sent") && (
          <div className="flex flex-col gap-2 border-t border-zinc-100 pt-3">
            <p className="text-xs text-zinc-600">
              {fill(t.dashboard.sendHint, { email: hasEmail ? t.dashboard.sendHintEmail : "" })}
            </p>
            <Button type="button" disabled={pending} onClick={() => act(() => sendAction(quoteId))}>
              {t.dashboard.send}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
