"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Input, Label } from "@/components/ui/input";
import type { Place } from "@/lib/validation/customer";
import { t } from "@/lib/i18n";

interface Suggestion {
  placeId: string;
  description: string;
}

/** Address field with server-proxied autocomplete (Google Places or mock). Free text is accepted as a fallback. */
export function AddressInput({
  token,
  label,
  value,
  onChange,
}: {
  token: string;
  label: string;
  value: Place | null;
  onChange: (p: Place | null) => void;
}) {
  const id = useId();
  const [text, setText] = useState(value?.address ?? "");
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [session] = useState(() => crypto.randomUUID());
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => () => clearTimeout(timer.current), []);

  function onType(v: string) {
    setText(v);
    onChange(v.trim().length >= 5 ? { address: v.trim(), placeId: null, lat: null, lng: null } : null);
    clearTimeout(timer.current);
    if (v.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    timer.current = setTimeout(async () => {
      const res = await fetch(
        `/api/q/${token}/places?input=${encodeURIComponent(v)}&session=${session}`,
      ).catch(() => null);
      if (!res?.ok) return;
      const json = (await res.json()) as { suggestions?: Suggestion[] };
      setSuggestions(json.suggestions ?? []);
    }, 250);
  }

  async function choose(s: Suggestion) {
    setSuggestions([]);
    setText(s.description);
    onChange({ address: s.description, placeId: s.placeId, lat: null, lng: null });
    const res = await fetch(
      `/api/q/${token}/places?placeId=${encodeURIComponent(s.placeId)}&session=${session}`,
    ).catch(() => null);
    if (!res?.ok) return;
    const json = (await res.json()) as {
      place?: { address: string; placeId: string; lat: number; lng: number } | null;
    };
    if (json.place) {
      setText(json.place.address);
      onChange({
        address: json.place.address,
        placeId: json.place.placeId,
        lat: json.place.lat,
        lng: json.place.lng,
      });
    }
  }

  return (
    <div className="relative flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={text}
        autoComplete="off"
        placeholder={t.customer.addressPlaceholder}
        onChange={(e) => onType(e.target.value)}
        role="combobox"
        aria-expanded={suggestions.length > 0}
        aria-controls={`${id}-list`}
      />
      {suggestions.length > 0 && (
        <ul
          id={`${id}-list`}
          role="listbox"
          className="absolute top-full z-10 mt-1 w-full rounded-md border border-zinc-200 bg-white shadow-lg"
        >
          {suggestions.map((s) => (
            <li key={s.placeId} role="option" aria-selected={false}>
              <button
                type="button"
                className="w-full px-3 py-3 text-left text-sm hover:bg-zinc-50"
                onClick={() => choose(s)}
              >
                {s.description}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
