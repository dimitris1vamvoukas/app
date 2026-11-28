import type { z } from "zod";
import { InvalidResponseError } from "./types";

/** Pulls the JSON object out of a model reply: tolerates ```json fences and leading/trailing prose. */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        // fall through
      }
    }
    throw new InvalidResponseError("response is not valid JSON", text);
  }
}

/** Parses and validates a model reply. Throws InvalidResponseError with a short, model-readable reason. */
export function parseModelJson<S extends z.ZodType>(schema: S, text: string): z.infer<S> {
  const json = extractJson(text);
  const result = schema.safeParse(json);
  if (!result.success) {
    const reason = result.error.issues
      .slice(0, 5)
      .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("; ");
    throw new InvalidResponseError(`schema mismatch: ${reason}`, text);
  }
  return result.data;
}
