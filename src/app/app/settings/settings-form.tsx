"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { Alert, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { saveSettingsAction, type SettingsState } from "./actions";

export interface SettingsFormValues {
  companyName: string;
  logoUrl: string | null;
  contactEmail: string;
  contactPhone: string;
  hourlyRate: string;
  fixedFee: string;
  extraManHourly: string;
  smsTemplate: string;
  notifyEmail: string;
  notifyPhone: string;
}

function F({
  name,
  label,
  defaultValue,
  error,
  prefix,
  suffix,
  type = "text",
  inputMode,
}: {
  name: string;
  label: string;
  defaultValue: string;
  error?: string;
  prefix?: string;
  suffix?: string;
  type?: string;
  inputMode?: "decimal" | "tel" | "email";
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      <div className="flex items-center gap-2">
        {prefix && <span className="text-sm text-zinc-500">{prefix}</span>}
        <Input
          id={name}
          name={name}
          type={type}
          inputMode={inputMode}
          defaultValue={defaultValue}
          aria-invalid={!!error}
        />
        {suffix && <span className="whitespace-nowrap text-sm text-zinc-500">{suffix}</span>}
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function SettingsForm({ values }: { values: SettingsFormValues }) {
  const [state, action, pending] = useActionState<SettingsState, FormData>(saveSettingsAction, {});
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} className="flex flex-col gap-6">
      {state.ok && <Alert tone="success">{t.settings.saved}</Alert>}
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <Card>
        <CardHeader>
          <CardTitle>{t.settings.brandingTitle}</CardTitle>
          <CardDescription>{t.settings.brandingDescription}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <F
            name="companyName"
            label={t.settings.companyName}
            defaultValue={values.companyName}
            error={fe.companyName}
          />
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="logo">{t.settings.logo}</Label>
            <div className="flex items-center gap-3">
              {values.logoUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- signed private URL
                <img src={values.logoUrl} alt="" className="h-10 w-10 rounded object-contain" />
              )}
              <Input id="logo" name="logo" type="file" accept="image/png,image/jpeg,image/webp" />
            </div>
            <p className={fe.logo ? "text-xs text-red-600" : "text-xs text-zinc-500"}>
              {fe.logo ?? t.settings.logoHint}
            </p>
          </div>
          <F
            name="contactEmail"
            label={t.settings.contactEmail}
            type="email"
            defaultValue={values.contactEmail}
            error={fe.contactEmail}
          />
          <F
            name="contactPhone"
            label={t.settings.contactPhone}
            type="tel"
            defaultValue={values.contactPhone}
            error={fe.contactPhone}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t.settings.ratesTitle}</CardTitle>
          <CardDescription>{t.settings.ratesDescription}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <F
            name="hourlyRate"
            label={t.settings.hourlyRate}
            prefix="$"
            suffix={t.settings.perHour}
            inputMode="decimal"
            defaultValue={values.hourlyRate}
            error={fe.hourlyRate}
          />
          <F
            name="fixedFee"
            label={t.settings.fixedFee}
            prefix="$"
            inputMode="decimal"
            defaultValue={values.fixedFee}
            error={fe.fixedFee}
          />
          <F
            name="extraManHourly"
            label={t.settings.extraManHourly}
            prefix="$"
            suffix={t.settings.perHour}
            inputMode="decimal"
            defaultValue={values.extraManHourly}
            error={fe.extraManHourly}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t.settings.smsTitle}</CardTitle>
          <CardDescription>{t.settings.smsDescription}</CardDescription>
        </CardHeader>
        <CardContent>
          <Label htmlFor="smsTemplate" className="sr-only">
            {t.settings.smsTitle}
          </Label>
          <Textarea
            id="smsTemplate"
            name="smsTemplate"
            rows={3}
            maxLength={480}
            defaultValue={values.smsTemplate}
            aria-invalid={!!fe.smsTemplate}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>{t.settings.notificationsTitle}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <F
            name="notifyEmail"
            label={t.settings.notifyEmail}
            type="email"
            defaultValue={values.notifyEmail}
            error={fe.notifyEmail}
          />
          <F
            name="notifyPhone"
            label={t.settings.notifyPhone}
            type="tel"
            defaultValue={values.notifyPhone}
            error={fe.notifyPhone}
          />
        </CardContent>
      </Card>
      <div>
        <Button type="submit" disabled={pending}>
          {t.common.save}
        </Button>
      </div>
    </form>
  );
}
