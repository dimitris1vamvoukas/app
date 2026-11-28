import "server-only";
import { env } from "@/lib/env";
import { inngest } from "./inngest";
import { handlers, type JobEvent } from "./handlers";

export type { JobEvent } from "./handlers";

/**
 * Enqueue background work. With INNGEST_EVENT_KEY → Inngest (durable, retried, step-level). Without it the same
 * handler runs in-process after the response is sent (local dev, tests, or a single long-running server).
 */
export async function enqueue(event: JobEvent): Promise<void> {
  if (env().INNGEST_EVENT_KEY) {
    await inngest.send({ name: event.name, data: event.data });
    return;
  }
  const run = async () => {
    try {
      await runInline(event);
    } catch (err) {
      console.error(`job ${event.name} failed`, err instanceof Error ? err.message : err);
    }
  };
  try {
    const { after } = await import("next/server");
    after(run);
  } catch {
    void run();
  }
}

/** Inline runner with simple retries (Inngest provides its own). */
export async function runInline(event: JobEvent, attempts = 2): Promise<void> {
  for (let i = 1; i <= attempts; i++) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- discriminated by event.name
      await (handlers[event.name] as (data: any) => Promise<void>)(event.data);
      return;
    } catch (err) {
      if (i === attempts) throw err;
    }
  }
}
