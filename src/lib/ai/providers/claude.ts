import Anthropic from "@anthropic-ai/sdk";
import { repairPrompt, SYSTEM_PROMPT, taskPrompt } from "../prompts";
import { audioJsonSchema, detectionJsonSchema, verificationJsonSchema } from "../schema";
import {
  InvalidResponseError,
  ProviderError,
  type ModelCall,
  type VisionProvider,
  type VisionTask,
} from "../types";
import { providerErrorFromStatus } from "../retry";

/** USD per million tokens (input, output). Used for the eval cost report; update if pricing changes. */
const PRICING: Record<string, [number, number]> = {
  "claude-opus-5-5": [4, 20],
  "claude-sonnet-5-5": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
  "claude-fable-5-2": [8, 40],
};

function schemaFor(task: VisionTask) {
  return task.kind === "detect"
    ? detectionJsonSchema
    : task.kind === "verify"
      ? verificationJsonSchema
      : audioJsonSchema;
}

export function claudeProvider(opts: {
  apiKey: string;
  model: string;
  effort?: "low" | "medium" | "high" | "xhigh" | "max";
}): VisionProvider {
  const client = new Anthropic({ apiKey: opts.apiKey, maxRetries: 0, timeout: 180_000 });
  return {
    name: "claude",
    model: opts.model,
    async run(task, runOpts): Promise<ModelCall> {
      const content: Anthropic.Beta.BetaContentBlockParam[] = [];
      if (task.kind !== "audio") {
        task.images.forEach((img, i) => {
          content.push({ type: "text", text: `Photo ${i + 1}` });
          content.push({
            type: "image",
            source: { type: "base64", media_type: "image/jpeg", data: img.jpeg.toString("base64") },
          });
        });
      }
      content.push({ type: "text", text: taskPrompt(task) });
      if (runOpts?.repairHint) content.push({ type: "text", text: repairPrompt(runOpts.repairHint) });

      const started = Date.now();
      let response: Anthropic.Beta.BetaMessage;
      try {
        response = await client.beta.messages.create(
          {
            model: opts.model,
            max_tokens: 16000,
            system: SYSTEM_PROMPT,
            messages: [{ role: "user", content }],
            output_config: {
              effort: opts.effort ?? "high",
              format: { type: "json_schema", schema: schemaFor(task) as unknown as Record<string, unknown> },
            },
            // Server-side fallback on a policy refusal (routes by refusal category).
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
          },
          { signal: runOpts?.signal },
        );
      } catch (err) {
        if (err instanceof Anthropic.APIError)
          throw providerErrorFromStatus("claude", err.status, err.message);
        throw new ProviderError(`claude: ${err instanceof Error ? err.message : "request failed"}`, true);
      }
      if (response.stop_reason === "refusal") throw new ProviderError("claude: request refused", false);
      const text = response.content
        .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
        .map((b) => b.text)
        .join("");
      if (response.stop_reason === "max_tokens")
        throw new InvalidResponseError("response truncated (max_tokens)", text);
      const [inPrice, outPrice] = PRICING[opts.model] ?? [4, 20];
      const inputTokens =
        response.usage.input_tokens +
        (response.usage.cache_creation_input_tokens ?? 0) +
        (response.usage.cache_read_input_tokens ?? 0);
      const outputTokens = response.usage.output_tokens;
      return {
        text,
        inputTokens,
        outputTokens,
        costUsd: (inputTokens * inPrice + outputTokens * outPrice) / 1_000_000,
        latencyMs: Date.now() - started,
        model: response.model,
      };
    },
  };
}
