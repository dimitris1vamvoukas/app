"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Alert, Card, CardContent } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { createRequestAction, type RequestState } from "./actions";

export function RequestForm() {
  const [state, action, pending] = useActionState<RequestState, FormData>(createRequestAction, {});
  const [copied, setCopied] = useState(false);
  const fe = state.fieldErrors ?? {};

  if (state.result) {
    const r = state.result;
    return (
      <Card>
        <CardContent className="flex flex-col gap-4 pt-5">
          <Alert tone={r.smsSent ? "success" : "warning"}>{r.message}</Alert>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="link">{t.requests.linkLabel}</Label>
            <div className="flex gap-2">
              <Input id="link" readOnly value={r.link} data-testid="customer-link" />
              <Button
                type="button"
                variant="outline"
                onClick={async () => {
                  await navigator.clipboard?.writeText(r.link).catch(() => undefined);
                  setCopied(true);
                }}
              >
                {copied ? t.requests.copied : t.requests.copy}
              </Button>
            </div>
            <p className="text-xs text-zinc-500">{r.expires}</p>
          </div>
          <div>
            <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
              {t.requests.another}
            </Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="pt-5">
        <form action={action} className="flex flex-col gap-4">
          {state.error && <Alert tone="danger">{state.error}</Alert>}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="customerName">{t.requests.customerName}</Label>
            <Input
              id="customerName"
              name="customerName"
              required
              maxLength={120}
              aria-invalid={!!fe.customerName}
            />
            {fe.customerName && <p className="text-xs text-red-600">{fe.customerName}</p>}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="customerPhone">{t.requests.customerPhone}</Label>
            <Input
              id="customerPhone"
              name="customerPhone"
              type="tel"
              inputMode="tel"
              required
              aria-invalid={!!fe.customerPhone}
            />
            <p className={fe.customerPhone ? "text-xs text-red-600" : "text-xs text-zinc-500"}>
              {fe.customerPhone ?? t.requests.customerPhoneHint}
            </p>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="customerEmail">
              {t.requests.customerEmail}{" "}
              <span className="font-normal text-zinc-500">({t.common.optional})</span>
            </Label>
            <Input id="customerEmail" name="customerEmail" type="email" aria-invalid={!!fe.customerEmail} />
            {fe.customerEmail && <p className="text-xs text-red-600">{fe.customerEmail}</p>}
          </div>
          <div>
            <Button type="submit" disabled={pending}>
              {t.requests.send}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
