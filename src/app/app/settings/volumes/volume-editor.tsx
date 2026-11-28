"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/card";
import { t } from "@/lib/i18n";
import { saveVolumeTableAction, type VolumeState } from "../actions";

export interface EditableVolumeRow {
  key: string;
  label: string;
  category: string;
  volumeM3: number;
  variancePct: number;
  extraMinutes: number;
  isNew?: boolean;
}

function slug(label: string) {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 64);
}

export function VolumeEditor({ initial }: { initial: EditableVolumeRow[] }) {
  const [rows, setRows] = useState(initial);
  const [state, action, pending] = useActionState<VolumeState, FormData>(saveVolumeTableAction, {});
  const update = (i: number, patch: Partial<EditableVolumeRow>) =>
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="rows" value={JSON.stringify(rows)} />
      {state.ok && <Alert tone="success">{t.volumes.saved}</Alert>}
      {state.error && <Alert tone="danger">{state.error}</Alert>}
      <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-zinc-50 text-left text-zinc-600">
            <tr>
              <th className="px-3 py-2">{t.volumes.item}</th>
              <th className="px-3 py-2">{t.volumes.category}</th>
              <th className="px-3 py-2">{t.volumes.volume}</th>
              <th className="px-3 py-2">{t.volumes.variance}</th>
              <th className="px-3 py-2">{t.volumes.extraMinutes}</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-t border-zinc-100" data-testid={`volume-row-${r.key}`}>
                <td className="px-3 py-1.5">
                  <Input
                    aria-label={`${t.volumes.item} ${i + 1}`}
                    value={r.label}
                    onChange={(e) =>
                      update(i, { label: e.target.value, key: r.isNew ? slug(e.target.value) : r.key })
                    }
                  />
                </td>
                <td className="px-3 py-1.5">
                  <Input
                    aria-label={t.volumes.category}
                    value={r.category}
                    onChange={(e) => update(i, { category: e.target.value })}
                  />
                </td>
                <td className="px-3 py-1.5">
                  <Input
                    aria-label={`${t.volumes.volume} ${r.label}`}
                    type="number"
                    step="any"
                    min={0}
                    max={50}
                    value={r.volumeM3}
                    onChange={(e) => update(i, { volumeM3: Number(e.target.value) })}
                  />
                </td>
                <td className="px-3 py-1.5">
                  <Input
                    type="number"
                    aria-label={t.volumes.variance}
                    min={0}
                    max={100}
                    value={r.variancePct}
                    onChange={(e) => update(i, { variancePct: Number(e.target.value) })}
                  />
                </td>
                <td className="px-3 py-1.5">
                  <Input
                    type="number"
                    aria-label={t.volumes.extraMinutes}
                    min={0}
                    max={600}
                    value={r.extraMinutes}
                    onChange={(e) => update(i, { extraMinutes: Number(e.target.value) })}
                  />
                </td>
                <td className="px-3 py-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}
                  >
                    {t.common.delete}
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex gap-3">
        <Button
          type="button"
          variant="outline"
          onClick={() =>
            setRows((rs) => [
              ...rs,
              {
                key: "",
                label: "",
                category: "other",
                volumeM3: 0.5,
                variancePct: 15,
                extraMinutes: 0,
                isNew: true,
              },
            ])
          }
        >
          {t.volumes.addItem}
        </Button>
        <Button type="submit" disabled={pending}>
          {t.common.save}
        </Button>
      </div>
    </form>
  );
}
