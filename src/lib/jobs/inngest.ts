import { Inngest } from "inngest";

/** Inngest client. Keys come from INNGEST_EVENT_KEY / INNGEST_SIGNING_KEY env vars (read by the SDK). */
export const inngest = new Inngest({ id: "movequote" });
