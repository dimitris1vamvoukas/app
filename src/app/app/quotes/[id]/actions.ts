"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { fill, t } from "@/lib/i18n";
import { buildEstimate } from "@/lib/analysis/estimate";
import { routes } from "@/lib/services/routes";
import { sms } from "@/lib/services/sms";
import { email } from "@/lib/services/email";
import { storage } from "@/lib/storage";
import {
  companyAddItem,
  companyDeleteItem,
  companyUpdateItem,
  EDITABLE,
  finalSchema,
  QuoteError,
  recomputeVolume,
  saveFinal,
  type QuoteStatus,
} from "@/lib/server/quotes";
import { approveQuote, sendQuote } from "@/lib/server/quote-workflow";
import { planFeatures } from "@/lib/billing/plans";

export type Result = { ok: true; message?: string } | { ok: false; error: string };

const id = z.uuid();

function fail(err: unknown): Result {
  if (err instanceof QuoteError) {
    const msg =
      err.code === "not_editable"
        ? t.dashboard.notEditable
        : err.code === "not_found"
          ? t.dashboard.notFound
          : t.common.error;
    return { ok: false, error: msg };
  }
  console.error(err);
  return { ok: false, error: t.common.error };
}

async function ctx(quoteId: unknown) {
  const member = await requireMember();
  const parsed = id.safeParse(quoteId);
  if (!parsed.success) throw new QuoteError("not_found");
  return { member, quoteId: parsed.data, database: await db() };
}

export async function updateItemAction(quoteId: string, input: unknown): Promise<Result> {
  try {
    const c = await ctx(quoteId);
    const v = z
      .object({
        itemId: z.uuid(),
        quantity: z.coerce.number().int().min(0).max(500).optional(),
        staying: z.boolean().optional(),
      })
      .parse(input);
    await companyUpdateItem(c.database, c.member, c.quoteId, v);
    revalidatePath(`/app/quotes/${c.quoteId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function addItemAction(quoteId: string, input: unknown): Promise<Result> {
  try {
    const c = await ctx(quoteId);
    const v = z
      .object({
        roomId: z.uuid(),
        label: z.string().trim().min(1).max(80),
        volumeKey: z
          .string()
          .regex(/^[a-z0-9_]{1,64}$/)
          .nullable(),
        quantity: z.coerce.number().int().min(1).max(500),
      })
      .parse(input);
    await companyAddItem(c.database, c.member, c.quoteId, v);
    revalidatePath(`/app/quotes/${c.quoteId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

export async function deleteItemAction(quoteId: string, itemId: unknown): Promise<Result> {
  try {
    const c = await ctx(quoteId);
    await companyDeleteItem(c.database, c.member, c.quoteId, z.uuid().parse(itemId));
    revalidatePath(`/app/quotes/${c.quoteId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

/** After inventory edits: recompute the volume (no AI call) and the system's time/price suggestion. */
export async function recalculateAction(quoteId: string): Promise<Result> {
  try {
    const c = await ctx(quoteId);
    const analysis = await c.database.asUser(c.member.userId, async (tx) => {
      const [q] = await tx.query<{ status: QuoteStatus }>(
        "select status from public.quotes where id = $1 and company_id = $2",
        [c.quoteId, c.member.companyId],
      );
      if (!q) throw new QuoteError("not_found");
      if (!EDITABLE.includes(q.status)) throw new QuoteError("not_editable");
      return recomputeVolume(tx, c.quoteId, c.member.companyId);
    });
    if (analysis) {
      const estimate = await buildEstimate({ db: c.database, routes: routes() }, c.quoteId, analysis);
      if (estimate) {
        await c.database.asUser(c.member.userId, (tx) =>
          tx.query("update public.quotes set estimate = $3::jsonb where id = $1 and company_id = $2", [
            c.quoteId,
            c.member.companyId,
            JSON.stringify(estimate),
          ]),
        );
      }
    }
    revalidatePath(`/app/quotes/${c.quoteId}`);
    return { ok: true };
  } catch (err) {
    return fail(err);
  }
}

function parseFinal(input: unknown) {
  return finalSchema.safeParse(input);
}

export async function saveFinalAction(quoteId: string, input: unknown): Promise<Result> {
  try {
    const c = await ctx(quoteId);
    const v = parseFinal(input);
    if (!v.success) return { ok: false, error: t.settings.invalid };
    await saveFinal(c.database, c.member, c.quoteId, v.data);
    revalidatePath(`/app/quotes/${c.quoteId}`);
    return { ok: true, message: t.dashboard.saved };
  } catch (err) {
    return fail(err);
  }
}

export async function approveAction(quoteId: string, input: unknown): Promise<Result> {
  try {
    const c = await ctx(quoteId);
    const v = parseFinal(input);
    if (!v.success) return { ok: false, error: t.settings.invalid };
    const features = await planFeatures(c.database, c.member.companyId);
    await approveQuote({ db: c.database, storage: storage() }, c.member, c.quoteId, v.data, {
      includeLogo: features.customLogo,
    });
    revalidatePath(`/app/quotes/${c.quoteId}`);
    revalidatePath("/app");
    return { ok: true, message: t.dashboard.approved };
  } catch (err) {
    return fail(err);
  }
}

export async function sendAction(quoteId: string): Promise<Result> {
  try {
    const c = await ctx(quoteId);
    const r = await sendQuote(
      { db: c.database, storage: storage(), sms: sms(), email: email(), appUrl: env().APP_URL },
      c.member,
      c.quoteId,
    );
    revalidatePath(`/app/quotes/${c.quoteId}`);
    revalidatePath("/app");
    if (!r.smsSent && !r.emailSent)
      return { ok: false, error: fill(t.dashboard.sendFailed, { reason: "SMS/email" }) };
    const [q] = await c.database.asUser(c.member.userId, (tx) =>
      tx.query<{ customer_name: string }>("select customer_name from public.quotes where id = $1", [
        c.quoteId,
      ]),
    );
    return { ok: true, message: fill(t.dashboard.sentOk, { name: q?.customer_name ?? "" }) };
  } catch (err) {
    if (err instanceof QuoteError && err.code === "not_approved")
      return { ok: false, error: fill(t.dashboard.sendFailed, { reason: "approve it first" }) };
    return fail(err);
  }
}
