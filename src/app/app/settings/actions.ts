"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { t } from "@/lib/i18n";
import { processLogo } from "@/lib/images/logo";
import { insertDefaultVolumeTable } from "@/lib/server/companies";
import { storage } from "@/lib/storage";
import { settingsSchema, volumeTableSchema } from "@/lib/validation/company";

export interface SettingsState {
  ok?: boolean;
  error?: string;
  fieldErrors?: Record<string, string>;
}

export async function saveSettingsAction(_prev: SettingsState, form: FormData): Promise<SettingsState> {
  const member = await requireMember();
  const parsed = settingsSchema.safeParse({
    companyName: form.get("companyName") ?? "",
    contactEmail: form.get("contactEmail") ?? "",
    contactPhone: form.get("contactPhone") ?? "",
    hourlyRate: form.get("hourlyRate") ?? "",
    fixedFee: form.get("fixedFee") ?? "",
    extraManHourly: form.get("extraManHourly") ?? "",
    smsTemplate: form.get("smsTemplate") ?? "",
    notifyEmail: form.get("notifyEmail") ?? "",
    notifyPhone: form.get("notifyPhone") ?? "",
  });
  if (!parsed.success) {
    const fieldErrors: Record<string, string> = {};
    for (const issue of parsed.error.issues) fieldErrors[String(issue.path[0])] = t.settings.invalid;
    return { error: t.settings.invalid, fieldErrors };
  }
  const v = parsed.data;

  let logoPath: string | undefined;
  const logo = form.get("logo");
  if (logo instanceof File && logo.size > 0) {
    const png = await processLogo(Buffer.from(await logo.arrayBuffer()));
    if (!png) return { error: t.settings.logoInvalid, fieldErrors: { logo: t.settings.logoInvalid } };
    logoPath = `companies/${member.companyId}/logo-${randomBytes(8).toString("hex")}.png`;
    await storage().put(logoPath, png, "image/png");
  }

  const database = await db();
  const oldLogo = await database.asUser(member.userId, async (tx) => {
    const [prev] = await tx.query<{ logo_path: string | null }>(
      "select logo_path from public.companies where id = $1",
      [member.companyId],
    );
    await tx.query(
      "update public.companies set name = $2, logo_path = coalesce($3, logo_path) where id = $1",
      [member.companyId, v.companyName, logoPath ?? null],
    );
    await tx.query(
      `update public.settings set hourly_rate_cents = $2, fixed_fee_cents = $3, extra_man_hourly_cents = $4,
         sms_template = $5, contact_email = $6, contact_phone = $7, notify_email = $8, notify_phone = $9,
         updated_at = now()
       where company_id = $1`,
      [
        member.companyId,
        v.hourlyRate,
        v.fixedFee,
        v.extraManHourly,
        v.smsTemplate,
        v.contactEmail,
        v.contactPhone,
        v.notifyEmail,
        v.notifyPhone,
      ],
    );
    return prev?.logo_path ?? null;
  });
  if (logoPath && oldLogo)
    await storage()
      .remove([oldLogo])
      .catch(() => undefined);
  revalidatePath("/app", "layout");
  return { ok: true };
}

export interface VolumeState {
  ok?: boolean;
  error?: string;
}

export async function saveVolumeTableAction(_prev: VolumeState, form: FormData): Promise<VolumeState> {
  const member = await requireMember();
  let raw: unknown;
  try {
    raw = JSON.parse(String(form.get("rows") ?? "[]"));
  } catch {
    return { error: t.settings.invalid };
  }
  const parsed = volumeTableSchema.safeParse(raw);
  if (!parsed.success) return { error: t.settings.invalid };
  const keys = new Set<string>();
  for (const r of parsed.data) {
    if (keys.has(r.key)) return { error: t.settings.invalid };
    keys.add(r.key);
  }
  const database = await db();
  await database.asUser(member.userId, async (tx) => {
    for (const r of parsed.data) {
      await tx.query(
        `insert into public.volume_table (company_id, key, label, category, volume_m3, variance, extra_minutes)
         values ($1, $2, $3, $4, $5, $6, $7)
         on conflict (company_id, key) do update set label = excluded.label, category = excluded.category,
           volume_m3 = excluded.volume_m3, variance = excluded.variance, extra_minutes = excluded.extra_minutes`,
        [member.companyId, r.key, r.label, r.category, r.volumeM3, r.variancePct / 100, r.extraMinutes],
      );
    }
    const keep = [...keys];
    await tx.query("delete from public.volume_table where company_id = $1 and not (key = any($2::text[]))", [
      member.companyId,
      keep,
    ]);
  });
  revalidatePath("/app/settings/volumes");
  return { ok: true };
}

export async function resetVolumeTableAction() {
  const member = await requireMember();
  const database = await db();
  await database.asUser(member.userId, async (tx) => {
    await tx.query("delete from public.volume_table where company_id = $1", [member.companyId]);
    await insertDefaultVolumeTable(tx, member.companyId);
  });
  revalidatePath("/app/settings/volumes");
}
