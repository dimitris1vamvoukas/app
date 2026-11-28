import { env } from "@/lib/env";
import { claudeProvider } from "./providers/claude";
import { geminiProvider } from "./providers/gemini";
import { mockProvider } from "./providers/mock";
import type { VisionProvider } from "./types";

export type ProviderName = "claude" | "gemini" | "mock";

/** Builds a specific provider, or null if its key is missing. */
export function buildProvider(name: ProviderName): VisionProvider | null {
  const e = env();
  if (name === "claude") {
    return e.ANTHROPIC_API_KEY
      ? claudeProvider({ apiKey: e.ANTHROPIC_API_KEY, model: e.ANTHROPIC_MODEL, effort: e.ANTHROPIC_EFFORT })
      : null;
  }
  if (name === "gemini")
    return e.GEMINI_API_KEY ? geminiProvider({ apiKey: e.GEMINI_API_KEY, model: e.GEMINI_MODEL }) : null;
  return mockProvider();
}

/**
 * The provider used by the app: VISION_PROVIDER if set and its key exists, else the first configured of
 * Claude → Gemini, else the mock.
 */
export function visionProvider(): VisionProvider {
  const e = env();
  if (e.VISION_PROVIDER) {
    const chosen = buildProvider(e.VISION_PROVIDER);
    if (chosen) return chosen;
  }
  return buildProvider("claude") ?? buildProvider("gemini") ?? mockProvider();
}
