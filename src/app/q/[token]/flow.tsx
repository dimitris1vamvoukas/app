"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import { CheckCircle2, Minus, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Label, Select, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/card";
import { fill, t } from "@/lib/i18n";
import type { CustomerState } from "@/lib/server/customer-flow";
import type { Access, CustomerStep, Place, SpecialItem } from "@/lib/validation/customer";
import { SPECIAL_TYPES } from "@/lib/validation/customer";
import * as actions from "./actions";
import { AddressInput } from "./address-input";
import { PhotosStep } from "./steps-photos";
import { AudioStep } from "./steps-audio";

const FLOW: CustomerStep[] = [
  "move",
  "rooms",
  "photos",
  "access",
  "specials",
  "boxes",
  "review",
  "audio",
  "privacy",
];

const DEFAULT_ACCESS: Access = {
  propertyType: "house",
  floor: 0,
  lift: false,
  stairsFlights: 0,
  parking: "driveway",
  carryMetres: 10,
  notes: "",
};

export function CustomerFlow({
  token,
  initial,
  companyName,
}: {
  token: string;
  initial: CustomerState;
  companyName: string;
}) {
  const [state, setState] = useState(initial);
  const [step, setStepLocal] = useState<CustomerStep>(
    initial.status !== "awaiting_customer" ? "done" : initial.step,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const firstName = state.customerName.split(/\s+/)[0] ?? state.customerName;

  const refresh = useCallback(async () => {
    const next = await actions.loadStateAction(token);
    if (next) setState(next);
  }, [token]);

  function go(next: CustomerStep) {
    setError(null);
    setStepLocal(next);
    window.scrollTo({ top: 0 });
    if (next !== "done") void actions.setStepAction(token, next);
  }

  /** Runs the step's save, then moves on. Errors keep the user on the step. */
  function saveAndGo(save: () => Promise<{ ok: boolean; error?: string } | void>, next: CustomerStep) {
    startTransition(async () => {
      const r = await save();
      if (r && !r.ok) {
        setError(r.error === "link_closed" ? t.link.invalidBody : t.common.error);
        return;
      }
      go(next);
    });
  }

  const idx = FLOW.indexOf(step);
  const nextStep = (FLOW[idx + 1] ?? "privacy") as CustomerStep;
  const prevStep = idx > 0 ? FLOW[idx - 1]! : "welcome";

  return (
    <div className="flex flex-col gap-5">
      {idx >= 0 && (
        <div className="flex items-center justify-between text-xs text-zinc-500">
          <button type="button" onClick={() => go(prevStep)} className="underline">
            {t.common.back}
          </button>
          <span>{fill(t.customer.stepOf, { n: idx + 1, total: FLOW.length })}</span>
        </div>
      )}
      {idx >= 0 && (
        <div className="h-1.5 w-full rounded bg-zinc-200" aria-hidden>
          <div
            className="h-1.5 rounded bg-[var(--brand)] transition-all"
            style={{ width: `${((idx + 1) / FLOW.length) * 100}%` }}
          />
        </div>
      )}
      {error && <Alert tone="danger">{error}</Alert>}

      {step === "welcome" && (
        <section className="flex flex-col gap-4">
          <h1 className="text-2xl font-semibold">{fill(t.customer.welcomeTitle, { name: firstName })}</h1>
          <p className="text-zinc-700">{fill(t.customer.welcomeBody, { company: companyName })}</p>
          <ul className="flex flex-col gap-2">
            {t.customer.welcomePoints.map((p) => (
              <li key={p} className="flex items-start gap-2 text-sm text-zinc-700">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand)]" />{" "}
                {fill(p, { company: companyName })}
              </li>
            ))}
          </ul>
          <Button size="lg" onClick={() => go("move")}>
            {t.customer.start}
          </Button>
        </section>
      )}

      {step === "move" && (
        <MoveStep
          token={token}
          state={state}
          pending={pending}
          onSave={(v) => saveAndGo(() => actions.saveMoveAction(token, v), nextStep)}
          onInvalid={() => setError(t.customer.addressRequired)}
        />
      )}

      {step === "rooms" && (
        <RoomsStep
          token={token}
          state={state}
          refresh={refresh}
          pending={pending}
          onNext={() => (state.rooms.length ? go(nextStep) : setError(t.customer.roomsRequired))}
        />
      )}

      {step === "photos" && (
        <section className="flex flex-col gap-4">
          <h1 className="text-xl font-semibold">{t.customer.photosTitle}</h1>
          <p className="text-sm text-zinc-600">{t.customer.photosBody}</p>
          <PhotosStep token={token} rooms={state.rooms} onChanged={refresh} />
          <Button
            size="lg"
            disabled={pending}
            onClick={() => {
              if (state.rooms.some((r) => r.photos.length === 0)) return setError(t.customer.photosRequired);
              saveAndGo(() => actions.startDetectionAction(token), nextStep);
            }}
          >
            {t.common.continue}
          </Button>
        </section>
      )}

      {step === "access" && (
        <AccessStep
          state={state}
          pending={pending}
          onSave={(v) => saveAndGo(() => actions.saveAccessAction(token, v), nextStep)}
        />
      )}

      {step === "specials" && (
        <SpecialsStep
          state={state}
          pending={pending}
          onSave={(v) => saveAndGo(() => actions.saveSpecialsAction(token, v), nextStep)}
        />
      )}

      {step === "boxes" && (
        <BoxesStep
          state={state}
          pending={pending}
          onSave={(n) => saveAndGo(() => actions.saveBoxesAction(token, n), nextStep)}
        />
      )}

      {step === "review" && (
        <ReviewStep token={token} state={state} refresh={refresh} onNext={() => go(nextStep)} />
      )}

      {step === "audio" && (
        <AudioStep
          token={token}
          hasAudio={state.hasAudio}
          onDone={async () => {
            await refresh();
            go(nextStep);
          }}
        />
      )}

      {step === "privacy" && (
        <PrivacyStep
          companyName={companyName}
          pending={pending}
          onSubmit={(accepted) =>
            startTransition(async () => {
              const r = await actions.submitAction(token, accepted);
              if (r.ok) return go("done");
              setError(r.error === "missing" ? t.customer.submitMissing : t.common.error);
            })
          }
        />
      )}

      {step === "done" && (
        <section className="flex flex-col items-center gap-3 py-10 text-center">
          <CheckCircle2 className="h-12 w-12 text-[var(--brand)]" />
          <h1 className="text-2xl font-semibold">{fill(t.customer.doneTitle, { name: firstName })}</h1>
          <p className="text-zinc-700">{fill(t.customer.doneBody, { company: companyName })}</p>
        </section>
      )}

      {idx >= 0 && <p className="text-center text-xs text-zinc-400">{t.customer.savedHint}</p>}
    </div>
  );
}

function MoveStep({
  token,
  state,
  pending,
  onSave,
  onInvalid,
}: {
  token: string;
  state: CustomerState;
  pending: boolean;
  onSave: (v: { origin: Place; destination: Place; moveDate: string | null }) => void;
  onInvalid: () => void;
}) {
  const [origin, setOrigin] = useState<Place | null>(state.origin);
  const [destination, setDestination] = useState<Place | null>(state.destination);
  const [date, setDate] = useState(state.moveDate ?? "");
  const today = new Date().toISOString().slice(0, 10);
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t.customer.moveTitle}</h1>
      <AddressInput token={token} label={t.customer.from} value={origin} onChange={setOrigin} />
      <AddressInput token={token} label={t.customer.to} value={destination} onChange={setDestination} />
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="moveDate">{t.customer.moveDate}</Label>
        <Input id="moveDate" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} />
        <p className="text-xs text-zinc-500">{t.customer.moveDateHint}</p>
      </div>
      <Button
        size="lg"
        disabled={pending}
        onClick={() =>
          origin && destination ? onSave({ origin, destination, moveDate: date || null }) : onInvalid()
        }
      >
        {t.common.continue}
      </Button>
    </section>
  );
}

function RoomsStep({
  token,
  state,
  refresh,
  pending,
  onNext,
}: {
  token: string;
  state: CustomerState;
  refresh: () => Promise<void>;
  pending: boolean;
  onNext: () => void;
}) {
  const [custom, setCustom] = useState("");
  const [busy, startTransition] = useTransition();
  const add = (name: string, fromCustomField = false) =>
    startTransition(async () => {
      const n = name.trim();
      if (!n) return;
      // Only clear the text box when its own value was added: a quick-room tap finishing later must not wipe
      // a name the customer is typing in the meantime.
      if (fromCustomField) setCustom((current) => (current.trim() === n ? "" : current));
      await actions.addRoomAction(token, n);
      await refresh();
    });
  const remove = (id: string) =>
    startTransition(async () => {
      await actions.removeRoomAction(token, id);
      await refresh();
    });
  const names = new Set(state.rooms.map((r) => r.name));
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t.customer.roomsTitle}</h1>
      <p className="text-sm text-zinc-600">{t.customer.roomsBody}</p>
      <div className="flex flex-wrap gap-2">
        {t.customer.quickRooms
          .filter((r) => !names.has(r))
          .map((r) => (
            <Button key={r} type="button" variant="outline" size="sm" disabled={busy} onClick={() => add(r)}>
              <Plus className="h-3.5 w-3.5" /> {r}
            </Button>
          ))}
      </div>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          add(custom, true);
        }}
      >
        <Label htmlFor="customRoom" className="sr-only">
          {t.customer.customRoom}
        </Label>
        <Input
          id="customRoom"
          placeholder={t.customer.customRoom}
          value={custom}
          maxLength={60}
          onChange={(e) => setCustom(e.target.value)}
        />
        <Button type="submit" variant="secondary" disabled={busy}>
          {t.customer.addRoom}
        </Button>
      </form>
      <ul className="flex flex-col gap-2" data-testid="room-list">
        {state.rooms.map((r) => (
          <li
            key={r.id}
            className="flex items-center justify-between rounded-md border border-zinc-200 bg-white px-3 py-2"
          >
            <span>{r.name}</span>
            <button
              type="button"
              aria-label={fill(t.customer.removeRoom, { room: r.name })}
              onClick={() => remove(r.id)}
              disabled={busy}
            >
              <X className="h-4 w-4 text-zinc-500" />
            </button>
          </li>
        ))}
      </ul>
      <Button size="lg" disabled={pending || busy} onClick={onNext}>
        {t.common.continue}
      </Button>
    </section>
  );
}

function AccessFields({
  prefix,
  value,
  onChange,
}: {
  prefix: string;
  value: Access;
  onChange: (a: Access) => void;
}) {
  const set = <K extends keyof Access>(k: K, v: Access[K]) => onChange({ ...value, [k]: v });
  const id = (s: string) => `${prefix}-${s}`;
  return (
    <div className="grid grid-cols-2 gap-3">
      <div className="col-span-2 flex flex-col gap-1.5">
        <Label htmlFor={id("type")}>{t.customer.propertyType}</Label>
        <Select
          id={id("type")}
          value={value.propertyType}
          onChange={(e) => set("propertyType", e.target.value as Access["propertyType"])}
        >
          {Object.entries(t.customer.propertyTypes).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id("floor")}>{t.customer.floor}</Label>
        <Input
          id={id("floor")}
          type="number"
          inputMode="numeric"
          min={0}
          max={80}
          value={value.floor}
          onChange={(e) => set("floor", Number(e.target.value))}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id("stairs")}>{t.customer.stairs}</Label>
        <Input
          id={id("stairs")}
          type="number"
          inputMode="numeric"
          min={0}
          max={20}
          value={value.stairsFlights}
          onChange={(e) => set("stairsFlights", Number(e.target.value))}
        />
      </div>
      <label className="col-span-2 flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={value.lift}
          onChange={(e) => set("lift", e.target.checked)}
        />
        {t.customer.lift}
      </label>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id("parking")}>{t.customer.parking}</Label>
        <Select
          id={id("parking")}
          value={value.parking}
          onChange={(e) => set("parking", e.target.value as Access["parking"])}
        >
          {Object.entries(t.customer.parkingTypes).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </Select>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={id("carry")}>{t.customer.carry}</Label>
        <Input
          id={id("carry")}
          type="number"
          inputMode="numeric"
          min={0}
          max={500}
          value={value.carryMetres}
          onChange={(e) => set("carryMetres", Number(e.target.value))}
        />
      </div>
      <div className="col-span-2 flex flex-col gap-1.5">
        <Label htmlFor={id("notes")}>{t.customer.accessNotes}</Label>
        <Textarea
          id={id("notes")}
          rows={2}
          maxLength={500}
          value={value.notes}
          onChange={(e) => set("notes", e.target.value)}
        />
      </div>
    </div>
  );
}

function AccessStep({
  state,
  pending,
  onSave,
}: {
  state: CustomerState;
  pending: boolean;
  onSave: (v: { origin: Access; destination: Access }) => void;
}) {
  const [origin, setOrigin] = useState<Access>(state.originAccess ?? DEFAULT_ACCESS);
  const [destination, setDestination] = useState<Access>(state.destinationAccess ?? DEFAULT_ACCESS);
  return (
    <section className="flex flex-col gap-5">
      <h1 className="text-xl font-semibold">{t.customer.accessTitle}</h1>
      <p className="text-sm text-zinc-600">{t.customer.accessBody}</p>
      <fieldset className="rounded-lg border border-zinc-200 bg-white p-4">
        <legend className="px-1 font-medium">{t.customer.from}</legend>
        <AccessFields prefix="origin" value={origin} onChange={setOrigin} />
      </fieldset>
      <fieldset className="rounded-lg border border-zinc-200 bg-white p-4">
        <legend className="px-1 font-medium">{t.customer.to}</legend>
        <AccessFields prefix="destination" value={destination} onChange={setDestination} />
      </fieldset>
      <Button size="lg" disabled={pending} onClick={() => onSave({ origin, destination })}>
        {t.common.continue}
      </Button>
    </section>
  );
}

function SpecialsStep({
  state,
  pending,
  onSave,
}: {
  state: CustomerState;
  pending: boolean;
  onSave: (v: SpecialItem[]) => void;
}) {
  const [selected, setSelected] = useState<Record<string, string | undefined>>(
    Object.fromEntries(state.specials.map((s) => [s.type, s.notes ?? ""])),
  );
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t.customer.specialsTitle}</h1>
      <p className="text-sm text-zinc-600">{t.customer.specialsBody}</p>
      {SPECIAL_TYPES.map((type) => {
        const on = selected[type] !== undefined;
        return (
          <div key={type} className="rounded-lg border border-zinc-200 bg-white p-3">
            <label className="flex items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={on}
                onChange={(e) =>
                  setSelected((s) => {
                    const next = { ...s };
                    if (e.target.checked) next[type] = "";
                    else delete next[type];
                    return next;
                  })
                }
              />
              {t.customer.specialTypes[type]}
            </label>
            {on && (
              <Input
                className="mt-2"
                aria-label={`${t.customer.specialTypes[type]} — ${t.customer.specialNotes}`}
                placeholder={t.customer.specialNotes}
                maxLength={300}
                value={selected[type]}
                onChange={(e) => setSelected((s) => ({ ...s, [type]: e.target.value }))}
              />
            )}
          </div>
        );
      })}
      <Button
        size="lg"
        disabled={pending}
        onClick={() =>
          onSave(
            Object.entries(selected)
              .filter((e): e is [SpecialItem["type"], string] => e[1] !== undefined)
              .map(([type, notes]) => ({ type, notes })),
          )
        }
      >
        {t.common.continue}
      </Button>
    </section>
  );
}

function BoxesStep({
  state,
  pending,
  onSave,
}: {
  state: CustomerState;
  pending: boolean;
  onSave: (n: number) => void;
}) {
  const [n, setN] = useState(state.boxes ?? 0);
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t.customer.boxesTitle}</h1>
      <p className="text-sm text-zinc-600">{t.customer.boxesBody}</p>
      <div className="flex items-center justify-center gap-4">
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={fill(t.customer.decrease, { item: "boxes" })}
          onClick={() => setN((v) => Math.max(0, v - 5))}
        >
          <Minus className="h-4 w-4" />
        </Button>
        <Label htmlFor="boxes" className="sr-only">
          {t.customer.boxesLabel}
        </Label>
        <Input
          id="boxes"
          className="w-24 text-center text-lg"
          type="number"
          inputMode="numeric"
          min={0}
          max={2000}
          value={n}
          onChange={(e) => setN(Math.max(0, Math.min(2000, Number(e.target.value) || 0)))}
        />
        <Button
          type="button"
          variant="outline"
          size="icon"
          aria-label={fill(t.customer.increase, { item: "boxes" })}
          onClick={() => setN((v) => Math.min(2000, v + 5))}
        >
          <Plus className="h-4 w-4" />
        </Button>
      </div>
      <Button size="lg" disabled={pending} onClick={() => onSave(n)}>
        {t.common.continue}
      </Button>
    </section>
  );
}

function ReviewStep({
  token,
  state,
  refresh,
  onNext,
}: {
  token: string;
  state: CustomerState;
  refresh: () => Promise<void>;
  onNext: () => void;
}) {
  const isAnalysing = (r: CustomerState["rooms"][number]) =>
    r.detectionStatus === "pending" ||
    r.detectionStatus === "running" ||
    (r.detectionStatus === "idle" && r.photos.length > 0);
  const analysing = state.rooms.some(isAnalysing);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!analysing) return;
    const id = setInterval(() => void refresh(), 1500);
    return () => clearInterval(id);
  }, [analysing, refresh]);

  const [busy, startTransition] = useTransition();
  // Optimistic edits so the counter/checkbox respond instantly on slow connections.
  const [overrides, setOverrides] = useState<Record<string, { quantity?: number; staying?: boolean }>>({});
  const update = (itemId: string, patch: { quantity?: number; staying?: boolean }) => {
    setOverrides((o) => ({ ...o, [itemId]: { ...o[itemId], ...patch } }));
    startTransition(async () => {
      await actions.updateItemAction(token, { itemId, ...patch });
      await refresh();
      setOverrides((o) => {
        const next = { ...o };
        delete next[itemId];
        return next;
      });
    });
  };
  const view = (it: CustomerState["rooms"][number]["items"][number]) => ({ ...it, ...overrides[it.id] });

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t.customer.reviewTitle}</h1>
      <p className="text-sm text-zinc-600">{t.customer.reviewBody}</p>
      {state.rooms.map((room) => (
        <div
          key={room.id}
          className="rounded-lg border border-zinc-200 bg-white p-4"
          data-testid={`review-room-${room.name}`}
        >
          <h2 className="font-semibold">{room.name}</h2>
          {isAnalysing(room) && (
            <p className="mt-2 animate-pulse text-sm text-zinc-500">{t.customer.analysing}</p>
          )}
          {room.detectionStatus === "failed" && (
            <p className="mt-2 text-sm text-amber-700">{t.customer.detectionFailed}</p>
          )}
          {room.detectionStatus === "done" && room.items.length === 0 && (
            <p className="mt-2 text-sm text-zinc-500">{t.customer.noItems}</p>
          )}
          <ul className="mt-2 divide-y divide-zinc-100">
            {room.items.map(view).map((it) => (
              <li key={it.id} className="flex items-center gap-2 py-2" data-testid={`item-${it.label}`}>
                <span className={`flex-1 text-sm ${it.staying ? "text-zinc-400 line-through" : ""}`}>
                  {it.label}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={busy || it.quantity <= 0}
                  aria-label={fill(t.customer.decrease, { item: it.label })}
                  onClick={() => update(it.id, { quantity: it.quantity - 1 })}
                >
                  <Minus className="h-4 w-4" />
                </Button>
                <span className="w-6 text-center text-sm tabular-nums" data-testid="qty">
                  {it.quantity}
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  aria-label={fill(t.customer.increase, { item: it.label })}
                  onClick={() => update(it.id, { quantity: it.quantity + 1 })}
                >
                  <Plus className="h-4 w-4" />
                </Button>
                <label className="flex items-center gap-1 text-xs text-zinc-600">
                  <input
                    type="checkbox"
                    checked={it.staying}
                    disabled={busy}
                    onChange={(e) => update(it.id, { staying: e.target.checked })}
                    aria-label={`${t.customer.staying}: ${it.label}`}
                  />
                  {t.customer.staying}
                </label>
              </li>
            ))}
          </ul>
          <AddItem
            token={token}
            roomId={room.id}
            roomName={room.name}
            catalog={state.catalog}
            onAdded={refresh}
          />
        </div>
      ))}
      <Button size="lg" disabled={busy} onClick={onNext}>
        {t.common.continue}
      </Button>
    </section>
  );
}

function AddItem({
  token,
  roomId,
  roomName,
  catalog,
  onAdded,
}: {
  token: string;
  roomId: string;
  roomName: string;
  catalog: { key: string; label: string }[];
  onAdded: () => Promise<void>;
}) {
  const [key, setKey] = useState("");
  const [other, setOther] = useState("");
  const [qty, setQty] = useState(1);
  const [busy, startTransition] = useTransition();
  const label = key === "__other" ? other.trim() : (catalog.find((c) => c.key === key)?.label ?? "");
  return (
    <form
      className="mt-3 flex flex-wrap items-end gap-2 border-t border-zinc-100 pt-3"
      aria-label={fill(t.customer.addItemTitle, { room: roomName })}
      onSubmit={(e) => {
        e.preventDefault();
        if (!label) return;
        startTransition(async () => {
          await actions.addItemAction(token, {
            roomId,
            label,
            volumeKey: key === "__other" ? "other_medium" : key,
            quantity: qty,
          });
          setKey("");
          setOther("");
          setQty(1);
          await onAdded();
        });
      }}
    >
      <div className="flex min-w-40 flex-1 flex-col gap-1">
        <Label htmlFor={`add-${roomId}`} className="text-xs">
          {fill(t.customer.addItemTitle, { room: roomName })}
        </Label>
        <Select id={`add-${roomId}`} value={key} onChange={(e) => setKey(e.target.value)}>
          <option value="">—</option>
          {catalog.map((c) => (
            <option key={c.key} value={c.key}>
              {c.label}
            </option>
          ))}
          <option value="__other">{t.customer.otherItem}</option>
        </Select>
      </div>
      {key === "__other" && (
        <Input
          aria-label={t.customer.itemName}
          className="min-w-32 flex-1"
          maxLength={80}
          value={other}
          onChange={(e) => setOther(e.target.value)}
        />
      )}
      <Input
        aria-label={t.customer.itemQty}
        className="w-16"
        type="number"
        min={1}
        max={500}
        value={qty}
        onChange={(e) => setQty(Math.max(1, Number(e.target.value) || 1))}
      />
      <Button type="submit" variant="secondary" disabled={busy || !label}>
        {t.common.add}
      </Button>
    </form>
  );
}

function PrivacyStep({
  companyName,
  pending,
  onSubmit,
}: {
  companyName: string;
  pending: boolean;
  onSubmit: (accepted: boolean) => void;
}) {
  const [accepted, setAccepted] = useState(false);
  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t.customer.privacyTitle}</h1>
      <p className="text-sm text-zinc-700">{fill(t.customer.privacyBody, { company: companyName })}</p>
      <a href="/privacy" target="_blank" className="text-sm underline">
        {t.customer.privacyLink}
      </a>
      <label className="flex items-center gap-3 text-sm font-medium">
        <input
          type="checkbox"
          className="h-5 w-5"
          checked={accepted}
          onChange={(e) => setAccepted(e.target.checked)}
        />
        {t.customer.privacyAccept}
      </label>
      <Button size="lg" disabled={!accepted || pending} onClick={() => onSubmit(accepted)}>
        {fill(t.customer.submit, { company: companyName })}
      </Button>
    </section>
  );
}
