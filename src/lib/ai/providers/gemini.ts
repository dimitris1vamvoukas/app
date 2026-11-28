import { ApiError, GoogleGenAI, type Part } from "@google/genai";
import { repairPrompt, SYSTEM_PROMPT, taskPrompt } from "../prompts";
import { audioJsonSchema, detectionJsonSchema, verificationJsonSchema } from "../schema";
import { ProviderError, type ModelCall, type VisionProvider, type VisionTask } from "../types";
import { providerErrorFromStatus } from "../retry";

/** USD per million tokens (input, output) for prompts ≤ 200k tokens. Update if pricing changes. */
const PRICING: Record<string, [number, number]> = {
  "gemini-2.5-pro": [1.25, 10],
  "gemini-2.5-flash": [0.3, 2.5],
};

function schemaFor(task: VisionTask) {
  return task.kind === "detect"
    ? detectionJsonSchema
    : task.kind === "verify"
      ? verificationJsonSchema
      : audioJsonSchema;
}

export function geminiProvider(opts: { apiKey: string; model: string }): VisionProvider {
  const ai = new GoogleGenAI({ apiKey: opts.apiKey });
  return {
    name: "gemini",
    model: opts.model,
    async run(task, runOpts): Promise<ModelCall> {
      const parts: Part[] = [];
      if (task.kind !== "audio") {
        task.images.forEach((img, i) => {
          parts.push({ text: `Photo ${i + 1}` });
          parts.push({ inlineData: { mimeType: "image/jpeg", data: img.jpeg.toString("base64") } });
        });
      }
      parts.push({ text: taskPrompt(task) });
      if (runOpts?.repairHint) parts.push({ text: repairPrompt(runOpts.repairHint) });
      const started = Date.now();
      try {
        const res = await ai.models.generateContent({
          model: opts.model,
          contents: [{ role: "user", parts }],
          config: {
            systemInstruction: SYSTEM_PROMPT,
            responseMimeType: "application/json",
            responseJsonSchema: schemaFor(task),
            abortSignal: runOpts?.signal,
          },
        });
        const text = res.text ?? "";
        const inputTokens = res.usageMetadata?.promptTokenCount ?? 0;
        const outputTokens =
          (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0);
        const [inPrice, outPrice] = PRICING[opts.model] ?? [1.25, 10];
        return {
          text,
          inputTokens,
          outputTokens,
          costUsd: (inputTokens * inPrice + outputTokens * outPrice) / 1_000_000,
          latencyMs: Date.now() - started,
          model: opts.model,
        };
      } catch (err) {
        if (err instanceof ApiError) throw providerErrorFromStatus("gemini", err.status, err.message);
        throw new ProviderError(`gemini: ${err instanceof Error ? err.message : "request failed"}`, true);
      }
    },
  };
}
