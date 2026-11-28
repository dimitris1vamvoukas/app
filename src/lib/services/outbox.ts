import "server-only";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";

/** Mock delivery log for SMS/email when no provider key is configured. Lets dev and e2e read what was "sent". */
export interface OutboxMessage {
  channel: "sms" | "email";
  to: string;
  subject?: string;
  body: string;
  attachments?: { filename: string; bytes: number }[];
  sentAt: string;
}

function file() {
  const dir = process.env.LOCAL_STORAGE_DIR ?? ".data/storage";
  return path.resolve(/* turbopackIgnore: true */ dir, "outbox.jsonl");
}

export async function writeOutbox(msg: Omit<OutboxMessage, "sentAt">) {
  const f = file();
  await mkdir(path.dirname(f), { recursive: true });
  await appendFile(f, JSON.stringify({ ...msg, sentAt: new Date().toISOString() }) + "\n");
}

export async function readOutbox(): Promise<OutboxMessage[]> {
  try {
    const raw = await readFile(file(), "utf8");
    return raw
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l) as OutboxMessage);
  } catch {
    return [];
  }
}
