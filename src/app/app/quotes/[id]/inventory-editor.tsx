"use client";

import { useState, useTransition } from "react";
import { Minus, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Select } from "@/components/ui/input";
import { fill, t } from "@/lib/i18n";
import type { QuoteDetail } from "@/lib/server/quotes";
import { addItemAction, deleteItemAction, recalculateAction, updateItemAction } from "./actions";

type Room = QuoteDetail["rooms"][number];

function confidenceTone(c: number | null) {
  if (c === null) return "neutral" as const;
  return c >= 0.8 ? ("success" as const) : c >= 0.6 ? ("warning" as const) : ("danger" as const);
}

export function InventoryEditor({
  quoteId,
  rooms,
  catalog,
  editable,
}: {
  quoteId: string;
  rooms: Room[];
  catalog: { key: string; label: string }[];
  editable: boolean;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ ok: boolean; error?: string }>) =>
    start(async () => {
      const r = await fn();
      setError(r.ok ? null : (r.error ?? t.common.error));
    });

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <CardTitle>{t.dashboard.inventory}</CardTitle>
        {editable && (
          <Button
            size="sm"
            variant="outline"
            disabled={pending}
            onClick={() => run(() => recalculateAction(quoteId))}
          >
            {t.dashboard.recalculate}
          </Button>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {error && <p className="text-sm text-red-600">{error}</p>}
        {rooms.map((room) => (
          <section key={room.id} data-testid={`company-room-${room.name}`}>
            <h3 className="font-semibold">{room.name}</h3>
            <div className="mt-2 grid grid-cols-4 gap-2 sm:grid-cols-6">
              {room.photos.map((p) => (
                <a
                  key={p.id}
                  href={p.url}
                  target="_blank"
                  rel="noreferrer"
                  className="relative block aspect-square overflow-hidden rounded bg-zinc-100"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- private signed URL */}
                  <img
                    src={p.url}
                    alt=""
                    className={`h-full w-full object-cover ${p.status === "ok" ? "" : "opacity-40"}`}
                  />
                  {p.status !== "ok" && (
                    <span className="absolute inset-x-0 bottom-0 bg-black/60 px-1 text-[10px] text-white">
                      {t.dashboard.photoStatus[p.status as keyof typeof t.dashboard.photoStatus] ?? p.status}
                    </span>
                  )}
                </a>
              ))}
            </div>
            <table className="mt-3 w-full text-sm">
              <tbody>
                {room.items.map((it) => (
                  <tr
                    key={it.id}
                    className="border-t border-zinc-100"
                    data-testid={`company-item-${it.label}`}
                  >
                    <td className={`py-1.5 ${it.staying ? "text-zinc-400 line-through" : ""}`}>
                      {it.label}
                      {it.notes && <div className="text-xs text-zinc-500">{it.notes}</div>}
                    </td>
                    <td className="py-1.5 text-xs">
                      <Badge tone="neutral">
                        {t.dashboard.source[it.source as keyof typeof t.dashboard.source] ?? it.source}
                      </Badge>
                      {it.customerEdited && (
                        <span className="ml-1 text-zinc-500">{t.dashboard.customerEdited}</span>
                      )}
                      {it.aiQuantity !== null && it.aiQuantity !== it.quantity && (
                        <span className="ml-1 text-zinc-500">
                          ({fill(t.dashboard.aiSaid, { n: it.aiQuantity })})
                        </span>
                      )}
                    </td>
                    <td className="py-1.5">
                      {it.confidence !== null && (
                        <Badge tone={confidenceTone(it.confidence)} title={t.dashboard.confidence}>
                          {Math.round(it.confidence * 100)}%
                        </Badge>
                      )}
                    </td>
                    <td className="py-1.5">
                      <div className="flex items-center justify-end gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={!editable || pending || it.quantity <= 0}
                          aria-label={fill(t.customer.decrease, { item: it.label })}
                          onClick={() =>
                            run(() => updateItemAction(quoteId, { itemId: it.id, quantity: it.quantity - 1 }))
                          }
                        >
                          <Minus className="h-4 w-4" />
                        </Button>
                        <span className="w-6 text-center tabular-nums" data-testid="company-qty">
                          {it.quantity}
                        </span>
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={!editable || pending}
                          aria-label={fill(t.customer.increase, { item: it.label })}
                          onClick={() =>
                            run(() => updateItemAction(quoteId, { itemId: it.id, quantity: it.quantity + 1 }))
                          }
                        >
                          <Plus className="h-4 w-4" />
                        </Button>
                      </div>
                    </td>
                    <td className="py-1.5 text-right text-xs">
                      <label className="inline-flex items-center gap-1">
                        <input
                          type="checkbox"
                          checked={it.staying}
                          disabled={!editable || pending}
                          onChange={(e) =>
                            run(() => updateItemAction(quoteId, { itemId: it.id, staying: e.target.checked }))
                          }
                          aria-label={`${t.customer.staying}: ${it.label}`}
                        />
                        {t.customer.staying}
                      </label>
                    </td>
                    <td className="py-1.5 text-right">
                      {editable && (
                        <Button
                          size="icon"
                          variant="ghost"
                          disabled={pending}
                          aria-label={`${t.dashboard.deleteItem} ${it.label}`}
                          onClick={() => run(() => deleteItemAction(quoteId, it.id))}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {room.verificationChanges.length > 0 && (
              <details className="mt-1 text-xs text-zinc-500">
                <summary>AI second check: {room.verificationChanges.length} change(s)</summary>
                <ul className="list-disc pl-5">
                  {room.verificationChanges.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </details>
            )}
            {editable && (
              <AddRow
                quoteId={quoteId}
                roomId={room.id}
                roomName={room.name}
                catalog={catalog}
                run={run}
                pending={pending}
              />
            )}
          </section>
        ))}
      </CardContent>
    </Card>
  );
}

function AddRow({
  quoteId,
  roomId,
  roomName,
  catalog,
  run,
  pending,
}: {
  quoteId: string;
  roomId: string;
  roomName: string;
  catalog: { key: string; label: string }[];
  run: (fn: () => Promise<{ ok: boolean; error?: string }>) => void;
  pending: boolean;
}) {
  const [key, setKey] = useState("");
  const [qty, setQty] = useState(1);
  const label = catalog.find((c) => c.key === key)?.label;
  return (
    <form
      className="mt-2 flex gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!label) return;
        run(() => addItemAction(quoteId, { roomId, label, volumeKey: key, quantity: qty }));
        setKey("");
        setQty(1);
      }}
    >
      <Select
        aria-label={fill(t.customer.addItemTitle, { room: roomName })}
        value={key}
        onChange={(e) => setKey(e.target.value)}
      >
        <option value="">{t.dashboard.addItem}…</option>
        {catalog.map((c) => (
          <option key={c.key} value={c.key}>
            {c.label}
          </option>
        ))}
      </Select>
      <Input
        className="w-20"
        type="number"
        min={1}
        max={500}
        aria-label={t.customer.itemQty}
        value={qty}
        onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
      />
      <Button type="submit" variant="secondary" disabled={!label || pending}>
        {t.common.add}
      </Button>
    </form>
  );
}
