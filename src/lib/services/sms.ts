import "server-only";
import { env } from "@/lib/env";
import { writeOutbox } from "./outbox";

export interface SmsProvider {
  readonly kind: "twilio" | "mock";
  send(toE164: string, body: string): Promise<{ id: string }>;
}

/** Twilio via its REST API (no SDK needed). */
function twilio(sid: string, token: string, from: string): SmsProvider {
  return {
    kind: "twilio",
    async send(to, body) {
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${Buffer.from(`${sid}:${token}`).toString("base64")}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({ To: to, From: from, Body: body }),
          signal: AbortSignal.timeout(15_000),
        },
      );
      if (!res.ok) throw new Error(`Twilio error ${res.status}`);
      const json = (await res.json()) as { sid?: string };
      return { id: json.sid ?? "unknown" };
    },
  };
}

const mockSms: SmsProvider = {
  kind: "mock",
  async send(to, body) {
    await writeOutbox({ channel: "sms", to, body });
    return { id: `mock-${Date.now()}` };
  },
};

export function sms(): SmsProvider {
  const e = env();
  if (e.TWILIO_ACCOUNT_SID && e.TWILIO_AUTH_TOKEN && e.TWILIO_FROM_NUMBER) {
    return twilio(e.TWILIO_ACCOUNT_SID, e.TWILIO_AUTH_TOKEN, e.TWILIO_FROM_NUMBER);
  }
  return mockSms;
}
