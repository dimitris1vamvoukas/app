import { env } from "@/lib/env";

export interface TranscriptionProvider {
  readonly kind: "deepgram" | "whisper" | "mock";
  transcribe(audio: Buffer, contentType: string): Promise<string>;
}

/** Deepgram pre-recorded API (nova-3, Australian English). */
function deepgram(apiKey: string): TranscriptionProvider {
  return {
    kind: "deepgram",
    async transcribe(audio, contentType) {
      const res = await fetch(
        "https://api.deepgram.com/v1/listen?model=nova-3&language=en-AU&smart_format=true&punctuate=true",
        {
          method: "POST",
          headers: { Authorization: `Token ${apiKey}`, "Content-Type": contentType },
          body: new Uint8Array(audio),
          signal: AbortSignal.timeout(60_000),
        },
      );
      if (!res.ok) throw new Error(`deepgram ${res.status}`);
      const json = (await res.json()) as {
        results?: { channels?: { alternatives?: { transcript?: string }[] }[] };
      };
      return json.results?.channels?.[0]?.alternatives?.[0]?.transcript ?? "";
    },
  };
}

/** OpenAI Whisper transcription endpoint. */
function whisper(apiKey: string): TranscriptionProvider {
  return {
    kind: "whisper",
    async transcribe(audio, contentType) {
      const ext = contentType.includes("mp4") ? "m4a" : contentType.includes("ogg") ? "ogg" : "webm";
      const form = new FormData();
      form.set("file", new Blob([new Uint8Array(audio)], { type: contentType }), `note.${ext}`);
      form.set("model", "whisper-1");
      form.set("language", "en");
      const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}` },
        body: form,
        signal: AbortSignal.timeout(60_000),
      });
      if (!res.ok) throw new Error(`whisper ${res.status}`);
      return ((await res.json()) as { text?: string }).text ?? "";
    },
  };
}

/** Mock: a typical customer voice note, so the adjustment path is exercised without keys. */
export const MOCK_TRANSCRIPT =
  "Hi, just a couple of things. The sofa in the living room stays, we're leaving it for the new owners. " +
  "And there's also a bicycle in the garage. The driveway is quite steep, so maybe park on the street.";

const mockTranscription: TranscriptionProvider = {
  kind: "mock",
  async transcribe() {
    return MOCK_TRANSCRIPT;
  },
};

export function transcription(): TranscriptionProvider {
  const e = env();
  if (e.DEEPGRAM_API_KEY) return deepgram(e.DEEPGRAM_API_KEY);
  if (e.OPENAI_API_KEY) return whisper(e.OPENAI_API_KEY);
  return mockTranscription;
}
