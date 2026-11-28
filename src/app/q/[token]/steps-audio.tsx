"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { fill, t } from "@/lib/i18n";
import { uploadWithRetry } from "./upload";

const MAX_SECONDS = 120;

function pickMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  return ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"].find((m) =>
    MediaRecorder.isTypeSupported(m),
  );
}

/** Optional voice note at the end of the flow, kept deliberately low-key. Auto-stops at 2 minutes. */
export function AudioStep({
  token,
  hasAudio,
  onDone,
}: {
  token: string;
  hasAudio: boolean;
  onDone: () => Promise<void>;
}) {
  const [recording, setRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [saved, setSaved] = useState(hasAudio);
  const [error, setError] = useState<string | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const supported = typeof window !== "undefined" && !!navigator.mediaDevices?.getUserMedia && !!pickMime();

  useEffect(() => () => clearInterval(timer.current), []);

  async function start() {
    setError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = pickMime();
      const rec = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
      const chunks: Blob[] = [];
      const startedAt = Date.now();
      rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((tr) => tr.stop());
        clearInterval(timer.current);
        setRecording(false);
        const duration = Math.min(MAX_SECONDS, (Date.now() - startedAt) / 1000);
        const blob = new Blob(chunks, { type: rec.mimeType });
        const res = await uploadWithRetry(`/api/q/${token}/audio`, () => {
          const fd = new FormData();
          fd.set("file", blob, "note");
          fd.set("duration", String(duration));
          return fd;
        });
        if (res.ok) setSaved(true);
        else setError(t.common.error);
      };
      recorder.current = rec;
      rec.start(1000);
      setRecording(true);
      setSeconds(0);
      timer.current = setInterval(() => {
        setSeconds((s) => {
          if (s + 1 >= MAX_SECONDS && rec.state === "recording") rec.stop();
          return s + 1;
        });
      }, 1000);
    } catch {
      setError(t.customer.audioUnsupported);
    }
  }

  async function remove() {
    await fetch(`/api/q/${token}/audio`, { method: "DELETE" });
    setSaved(false);
  }

  return (
    <section className="flex flex-col gap-4">
      <h1 className="text-xl font-semibold">{t.customer.audioTitle}</h1>
      <p className="text-sm text-zinc-600">{t.customer.audioBody}</p>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!supported && <p className="text-sm text-zinc-500">{t.customer.audioUnsupported}</p>}
      {supported && !recording && !saved && (
        <Button type="button" variant="outline" onClick={start}>
          <Mic className="h-4 w-4" /> {t.customer.record}
        </Button>
      )}
      {recording && (
        <Button type="button" variant="destructive" onClick={() => recorder.current?.stop()}>
          <Square className="h-4 w-4" /> {t.customer.stop} · {fill(t.customer.recording, { s: seconds })}
        </Button>
      )}
      {saved && !recording && (
        <div className="flex items-center justify-between rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {t.customer.audioSaved}
          <button type="button" onClick={remove} aria-label={t.customer.deleteAudio}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      )}
      <Button size="lg" disabled={recording} onClick={() => void onDone()}>
        {saved ? t.common.continue : t.customer.skip}
      </Button>
    </section>
  );
}
