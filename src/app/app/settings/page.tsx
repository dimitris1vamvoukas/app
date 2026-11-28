import type { Metadata } from "next";
import { requireMember } from "@/lib/auth/member";
import { getSettings } from "@/lib/server/settings";
import { storage } from "@/lib/storage";
import { t } from "@/lib/i18n";
import { SettingsForm } from "./settings-form";

export const metadata: Metadata = { title: t.settings.title };

const dollars = (cents: number) => (cents / 100).toFixed(2).replace(/\.00$/, "");

export default async function SettingsPage() {
  const member = await requireMember();
  const s = await getSettings(member);
  const logoUrl = s.logoPath ? await storage().signedUrl(s.logoPath, 3600) : null;
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">{t.settings.title}</h1>
      <SettingsForm
        values={{
          companyName: s.companyName,
          logoUrl,
          contactEmail: s.contactEmail ?? "",
          contactPhone: s.contactPhone ?? "",
          hourlyRate: dollars(s.hourlyRateCents),
          fixedFee: dollars(s.fixedFeeCents),
          extraManHourly: dollars(s.extraManHourlyCents),
          smsTemplate: s.smsTemplate,
          notifyEmail: s.notifyEmail ?? "",
          notifyPhone: s.notifyPhone ?? "",
        }}
      />
    </div>
  );
}
