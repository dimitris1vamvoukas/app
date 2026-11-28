import type { Metadata } from "next";
import { requireMember } from "@/lib/auth/member";
import { db } from "@/lib/db";
import { loadVolumeTable } from "@/lib/server/settings";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { resetVolumeTableAction } from "../actions";
import { VolumeEditor } from "./volume-editor";

export const metadata: Metadata = { title: t.volumes.title };

export default async function VolumesPage() {
  const member = await requireMember();
  const database = await db();
  const rows = await database.asUser(member.userId, (tx) => loadVolumeTable(tx, member.companyId));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t.volumes.title}</h1>
          <p className="text-sm text-zinc-600">{t.volumes.description}</p>
        </div>
        <form action={resetVolumeTableAction}>
          <Button type="submit" variant="outline" size="sm">
            {t.volumes.reset}
          </Button>
        </form>
      </div>
      <VolumeEditor
        initial={rows.map((r) => ({
          key: r.key,
          label: r.label,
          category: r.category,
          volumeM3: r.volumeM3,
          variancePct: Math.round(r.variance * 100),
          extraMinutes: r.extraMinutes,
        }))}
      />
    </div>
  );
}
