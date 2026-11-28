export interface CatalogEntry {
  key: string;
  label: string;
}

export interface VisionImage {
  id: string;
  jpeg: Buffer;
}

export interface CurrentItem {
  key: string | null;
  label: string;
  quantity: number;
  photos: number[];
}

export type VisionTask =
  | { kind: "detect"; roomName: string; images: VisionImage[]; catalog: CatalogEntry[] }
  | { kind: "verify"; roomName: string; images: VisionImage[]; catalog: CatalogEntry[]; items: CurrentItem[] }
  | {
      kind: "audio";
      transcript: string;
      rooms: { name: string; items: { key: string | null; label: string; quantity: number }[] }[];
      catalog: CatalogEntry[];
    };

export interface ModelCall {
  text: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
  model: string;
}

export interface VisionProvider {
  readonly name: "claude" | "gemini" | "mock";
  readonly model: string;
  /**
   * Runs one task and returns the model's raw text (expected to be JSON). `repairHint` is set when a previous
   * attempt returned invalid JSON, so the provider can tell the model what was wrong.
   */
  run(task: VisionTask, opts?: { repairHint?: string; signal?: AbortSignal }): Promise<ModelCall>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryable: boolean,
    readonly status?: number,
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

export class InvalidResponseError extends Error {
  constructor(
    message: string,
    readonly raw: string,
  ) {
    super(message);
    this.name = "InvalidResponseError";
  }
}
