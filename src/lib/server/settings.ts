import "server-only";
import { db } from "@/lib/db";
import type { MemberContext } from "@/lib/auth/member";
import type { Queryable } from "@/lib/db/types";

export interface CompanySettings {
  companyId: string;
  companyName: string;
  logoPath: string | null;
  plan: string;
  hourlyRateCents: number;
  fixedFeeCents: number;
  extraManHourlyCents: number;
  smsTemplate: string;
  contactEmail: string | null;
  contactPhone: string | null;
  notifyEmail: string | null;
  notifyPhone: string | null;
}

export async function loadSettings(tx: Queryable, companyId: string): Promise<CompanySettings> {
  const [r] = await tx.query<{
    id: string;
    name: string;
    logo_path: string | null;
    plan: string;
    hourly_rate_cents: number;
    fixed_fee_cents: number;
    extra_man_hourly_cents: number;
    sms_template: string;
    contact_email: string | null;
    contact_phone: string | null;
    notify_email: string | null;
    notify_phone: string | null;
  }>(
    `select c.id, c.name, c.logo_path, c.plan, s.hourly_rate_cents, s.fixed_fee_cents, s.extra_man_hourly_cents,
            s.sms_template, s.contact_email, s.contact_phone, s.notify_email, s.notify_phone
       from public.companies c join public.settings s on s.company_id = c.id
      where c.id = $1`,
    [companyId],
  );
  if (!r) throw new Error("company not found");
  return {
    companyId: r.id,
    companyName: r.name,
    logoPath: r.logo_path,
    plan: r.plan,
    hourlyRateCents: r.hourly_rate_cents,
    fixedFeeCents: r.fixed_fee_cents,
    extraManHourlyCents: r.extra_man_hourly_cents,
    smsTemplate: r.sms_template,
    contactEmail: r.contact_email,
    contactPhone: r.contact_phone,
    notifyEmail: r.notify_email,
    notifyPhone: r.notify_phone,
  };
}

export async function getSettings(member: MemberContext): Promise<CompanySettings> {
  const database = await db();
  return database.asUser(member.userId, (tx) => loadSettings(tx, member.companyId));
}

export interface VolumeRow {
  key: string;
  label: string;
  category: string;
  volumeM3: number;
  variance: number;
  extraMinutes: number;
}

export async function loadVolumeTable(tx: Queryable, companyId: string): Promise<VolumeRow[]> {
  const rows = await tx.query<{
    key: string;
    label: string;
    category: string;
    volume_m3: number;
    variance: number;
    extra_minutes: number;
  }>(
    `select key, label, category, volume_m3::float8 as volume_m3, variance::float8 as variance, extra_minutes
       from public.volume_table where company_id = $1 order by category, label`,
    [companyId],
  );
  return rows.map((r) => ({
    key: r.key,
    label: r.label,
    category: r.category,
    volumeM3: Number(r.volume_m3),
    variance: Number(r.variance),
    extraMinutes: r.extra_minutes,
  }));
}
