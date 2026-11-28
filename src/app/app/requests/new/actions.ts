"use server";

import { z } from "zod";
import { requireMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { fill, t } from "@/lib/i18n";
import { formatDate } from "@/lib/format";
import { formatAuMobile, normaliseAuMobile } from "@/lib/phone";
import { buildRequestSms, createQuoteRequest, customerLink } from "@/lib/server/requests";
import { loadSettings } from "@/lib/server/settings";
import { sms } from "@/lib/services/sms";
import { recordQuoteUsage } from "@/lib/billing/usage";
import { reportOverage } from "@/lib/billing/overage";

export interface RequestState {
  fieldErrors?: Record<string, string>;
  error?: string;
  result?: { reference: string; link: string; smsSent: boolean; message: string; expires: string };
}

const schema = z.object({
  customerName: z.string().trim().min(1, t.requests.invalidName).max(120),
  customerPhone: z
    .string()
    .transform((s) => normaliseAuMobile(s))
    .refine((s): s is string => s !== null, t.requests.invalidPhone),
  customerEmail: z
    .string()
    .trim()
    .transform((s) => (s === "" ? null : s.toLowerCase()))
    .pipe(z.email(t.requests.invalidEmail).max(254).nullable()),
});

export async function createRequestAction(_prev: RequestState, form: FormData): Promise<RequestState> {
  const member = await requireMember();
  const parsed = schema.safeParse({
    customerName: form.get("customerName") ?? "",
    customerPhone: form.get("customerPhone") ?? "",
    customerEmail: form.get("customerEmail") ?? "",
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const i of parsed.error.issues) fieldErrors[String(i.path[0])] = i.message;
    return { fieldErrors };
  }
  const database = await db();
  // Reserve this week's slot atomically before creating the request (enforces plan limits under concurrency).
  const allowance = await recordQuoteUsage(database, member.companyId);
  if (!allowance.allowed) {
    return { error: allowance.reason === "no_plan" ? t.billing.noPlan : t.requests.limitReached };
  }

  const input = { ...parsed.data, customerPhone: parsed.data.customerPhone as string };
  const req = await createQuoteRequest(database, member, input);
  if (allowance.overage) await reportOverage(database, member.companyId);
  const settings = await database.asUser(member.userId, (tx) => loadSettings(tx, member.companyId));
  const link = customerLink(env().APP_URL, req.token);
  let smsSent = true;
  try {
    await sms().send(
      input.customerPhone,
      buildRequestSms(settings.smsTemplate, {
        customerName: input.customerName,
        companyName: settings.companyName,
        link,
      }),
    );
  } catch (err) {
    console.error("request sms failed", err instanceof Error ? err.message : err);
    smsSent = false;
  }
  return {
    result: {
      reference: req.reference,
      link,
      smsSent,
      expires: fill(t.requests.expiresOn, { date: formatDate(req.expiresAt) }),
      message: smsSent
        ? fill(t.requests.created, { reference: req.reference, phone: formatAuMobile(input.customerPhone) })
        : fill(t.requests.createdNoSms, { reference: req.reference }),
    },
  };
}
