import "server-only";
import { env } from "@/lib/env";
import { writeOutbox } from "./outbox";

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  replyTo?: string;
  attachments?: { filename: string; content: Buffer }[];
}

export interface EmailProvider {
  readonly kind: "resend" | "mock";
  send(msg: EmailMessage): Promise<{ id: string }>;
}

/** Resend via its REST API. */
function resend(apiKey: string, from: string): EmailProvider {
  return {
    kind: "resend",
    async send(msg) {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from,
          to: [msg.to],
          subject: msg.subject,
          text: msg.text,
          html: msg.html,
          reply_to: msg.replyTo,
          attachments: msg.attachments?.map((a) => ({
            filename: a.filename,
            content: a.content.toString("base64"),
          })),
        }),
        signal: AbortSignal.timeout(20_000),
      });
      if (!res.ok) throw new Error(`Resend error ${res.status}`);
      const json = (await res.json()) as { id?: string };
      return { id: json.id ?? "unknown" };
    },
  };
}

const mockEmail: EmailProvider = {
  kind: "mock",
  async send(msg) {
    await writeOutbox({
      channel: "email",
      to: msg.to,
      subject: msg.subject,
      body: msg.text,
      attachments: msg.attachments?.map((a) => ({ filename: a.filename, bytes: a.content.length })),
    });
    return { id: `mock-${Date.now()}` };
  },
};

export function email(): EmailProvider {
  const e = env();
  return e.RESEND_API_KEY ? resend(e.RESEND_API_KEY, e.EMAIL_FROM) : mockEmail;
}
